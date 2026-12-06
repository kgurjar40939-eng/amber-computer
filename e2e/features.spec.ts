import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { FAKE_HERMES_SCRIPT, freePort, skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Chat, history, memory, Obsidian and Hermes against the real built app, with stand-in
// Ollama and Hermes services so the tests are fast and need no model.

let dataDir: string
let localAppData: string
let vault: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  await skipSetup(dataDir)
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, AMBER_USER_DATA: dataDir, LOCALAPPDATA: localAppData },
  })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
}

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-features-'))
  localAppData = await mkdtemp(join(tmpdir(), 'amber-localappdata-'))
  // A tiny Obsidian vault.
  vault = await mkdtemp(join(tmpdir(), 'amber-vault-'))
  await mkdir(join(vault, '.obsidian'))
  await mkdir(join(vault, 'Projects'))
  await writeFile(join(vault, 'Projects', 'Garden.md'), '---\ntitle: Garden plan\n---\n## Tomatoes\nPlant the tomatoes beside the lavender in March.\n')
  await writeFile(join(vault, '.obsidian', 'hidden.md'), 'lavender secret config')
  // A stand-in Hermes install at %LOCALAPPDATA%\hermes\bin.
  const bin = join(localAppData, 'hermes', 'bin')
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, 'fake-hermes.mjs'), FAKE_HERMES_SCRIPT)
  await writeFile(join(bin, 'hermes.cmd'), `@"${process.execPath}" "%~dp0fake-hermes.mjs" %*\r\n`)
})

test.afterAll(async () => {
  await ollama.close()
})

test.beforeEach(async () => {
  await launch()
  // Every test talks to the stand-in Ollama, never the real one on this laptop.
  await page.evaluate((url) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: 'fake:1b', mode: 'local' } }), ollama.url)
})
test.afterEach(() => app.close())

test('chat streams a reply from the local model, and it survives a restart', async () => {
  await page.getByRole('textbox', { name: 'Message' }).fill('hello there')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.message.assistant .message-body').last()).toContainText('Echo: hello there')
  await expect(page.locator('.message.assistant .message-meta').last()).toContainText('fake:1b')
  await expect(page.locator('.model-btn')).toContainText('fake:1b')
  // The conversation shows up in the sidebar's recent chats.
  await expect(page.locator('.recents .recent').first()).toHaveText('hello there')
  await page.screenshot({ path: 'out/e2e/chat-reply.png' })

  await app.close()
  await launch()
  await page.getByRole('button', { name: 'Chats', exact: true }).click()
  await page.locator('.list-item').getByText('hello there').click()
  await expect(page.locator('.message.assistant .message-body').last()).toContainText('Echo: hello there')
})

test('"remember that…" saves a memory that later replies use', async () => {
  await page.getByRole('textbox', { name: 'Message' }).fill('Remember that I prefer green tea')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Remembered: “I prefer green tea”')).toBeVisible()
  await page.getByRole('button', { name: 'Memory' }).click()
  await expect(page.locator('main').getByText('I prefer green tea', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'New chat' }).click()
  await page.getByRole('textbox', { name: 'Message' }).fill('what tea do I like?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.message.assistant .message-body').last()).toContainText('[memory seen]')
})

test('Obsidian: index a vault, search it, and answer with the note as a source', async () => {
  await page.evaluate((path) => window.amber.obsidian.setVault(path), vault)
  await page.getByRole('button', { name: 'Notes', exact: true }).click()
  await expect(page.getByText(/^1 note ready/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('textbox', { name: 'Search notes' }).fill('lavender')
  await expect(page.locator('.list-item .title')).toHaveText(['Garden plan › Tomatoes'])

  await page.getByRole('button', { name: 'New chat' }).click()
  // Connecting the vault changed settings in the main process; the + menu must know.
  await page.getByRole('button', { name: 'More options' }).click()
  await expect(page.getByRole('menuitem', { name: /Use my notes/ })).toBeVisible()
  // Five answer styles to pick from; voice chat switches to its own style by itself.
  await expect(page.getByRole('menuitem', { name: /Voice companion/ })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: /details panel/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'Message' }).fill('When do I plant tomatoes?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.message.assistant .message-body').last()).toContainText('[notes seen]')
  await expect(page.locator('.message.assistant .source-chip').first()).toContainText('Garden plan › Tomatoes')
  const lastPrompt = ollama.chatBodies.at(-1)!.messages.map((m) => m.content).join('\n')
  expect(lastPrompt).toContain('Plant the tomatoes beside the lavender')
  expect(lastPrompt).not.toContain('lavender secret config')
  await page.screenshot({ path: 'out/e2e/chat-notes.png' })

  const created = await page.evaluate(() => window.amber.obsidian.createNote('From Amber', 'Hello vault'))
  expect(created).toBe('Amber/From Amber.md')
})

test('cloud mode without a provider refuses instead of guessing', async () => {
  await page.evaluate(() => window.amber.settings.set({ ai: { mode: 'cloud', cloudProvider: null } }))
  await page.getByRole('textbox', { name: 'Message' }).fill('anyone there?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.message-error').last()).toContainText('Online AI is set to Always, but it can')
  await page.evaluate(() => window.amber.settings.set({ ai: { mode: 'local' } }))
})

test('Hermes: start it, chat through it, and its model call goes through Amber’s gateway', async () => {
  const port = await freePort()
  await page.evaluate((p) => window.amber.settings.set({ hermes: { port: p }, ai: { mode: 'hybrid' } }), port)
  await page.getByRole('button', { name: 'Hermes' }).click()
  await expect(page.getByText('Hermes Agent 0.0.0-fake')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('heading', { name: 'Running' })).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: 'Installed skills' }).click()
  await expect(page.locator('.code-block').last()).toContainText('fake-skill')

  await page.getByRole('button', { name: 'Chat with Hermes' }).click()
  await page.getByRole('textbox', { name: 'Message' }).fill('book a table')
  await page.getByRole('button', { name: 'Send' }).click()
  const reply = page.locator('.message.assistant .message-body').last()
  await expect(reply).toContainText('Hermes via gateway: Gateway OK (Echo: book a table)')
  await expect(page.locator('.model-btn')).toContainText('Hermes')
  await page.screenshot({ path: 'out/e2e/hermes-chat.png' })

  await page.getByRole('button', { name: 'Hermes' }).click()
  await page.getByRole('button', { name: 'Emergency stop' }).click()
  await expect(page.getByRole('heading', { name: 'Stopped' })).toBeVisible({ timeout: 15_000 })
  const activity = await page.evaluate(() => window.amber.app.activity(50))
  expect(activity.some((a) => a.kind === 'gateway' && a.detail.includes('Ollama'))).toBe(true)
})

test('every page and settings tab renders without errors', async () => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const name of ['Chats', 'Projects', 'Notes', 'Files', 'Memory', 'Agents', 'Hermes', 'Automation']) {
    await page.locator('.sidebar').getByRole('button', { name, exact: true }).click()
    await expect(page.locator('main h1').first()).toHaveText(name)
  }
  await page.locator('.sidebar').getByRole('button', { name: 'Settings', exact: true }).click()
  for (const name of ['General', 'AI models', 'Voice', 'Privacy', 'About', 'Help']) {
    await page.locator('.settings-nav').getByRole('button', { name, exact: true }).click()
    await expect(page.locator('.settings-body h1')).toHaveText(name)
  }
  await page.locator('.settings-nav').getByRole('button', { name: 'AI models', exact: true }).click()
  // Settings changed outside the screen (here: by the test) must show up straight away.
  await expect(page.getByRole('group', { name: 'Use online AI' }).getByRole('button', { name: 'Never' })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: 'out/e2e/settings-ai.png' })
  await page.locator('.settings-nav').getByRole('button', { name: 'Voice', exact: true }).click()
  await expect(page.getByText('Wake word')).toHaveCount(0)
  await page.locator('.settings-nav').getByRole('button', { name: 'Help', exact: true }).click()
  // OpenRouter, Gemini, Groq and Tavily each say what their key looks like.
  await expect(page.getByText('It starts with')).toHaveCount(4)
  await page.screenshot({ path: 'out/e2e/help.png' })
  expect(errors).toEqual([])
})
