import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Version 0.14 (batch 2): versions of messages, rewriting a reply, comparing two models,
// saving code as a file, snipping the screen and exporting a project, against the built app.

let dataDir: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

async function launch(env: Record<string, string> = {}): Promise<void> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir, ...env } })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
}

async function restart(): Promise<void> {
  await app.close()
  await launch()
}

const useFakeOllama = (model = 'fake:1b'): Promise<unknown> =>
  page.evaluate(([url, m]) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: m, mode: 'local' } }), [ollama.url, model])

const messageBox = () => page.getByRole('textbox', { name: 'Message' })
const lastReply = () => page.locator('.message.assistant .message-body').last()
const send = async (text: string): Promise<void> => {
  await messageBox().fill(text)
  await messageBox().press('Enter')
  await expect(lastReply()).toContainText(`Echo: ${text}`)
}
const nav = (name: string) => page.getByRole('button', { name, exact: true }).first()
const userTexts = () => page.locator('.message.user .message-body')

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-batch2-'))
  await skipSetup(dataDir)
})
test.afterAll(() => ollama.close())

test.beforeEach(async () => {
  await launch()
  await useFakeOllama()
})
test.afterEach(() => app.close())

test('versions: edit message 1 of 3, switch back to the original three, both kept after a restart', async () => {
  await nav('New chat').click()
  await send('First question')
  await send('Second question')
  await send('Third question')
  const first = page.locator('.message.user').first()
  await first.hover()
  await first.getByRole('button', { name: 'Edit message' }).click()
  await page.getByRole('textbox', { name: 'Edit your message' }).fill('A better first question')
  await page.locator('.message.user.editing').getByRole('button', { name: 'Send' }).click()
  await expect(lastReply()).toContainText('Echo: A better first question')
  await expect(userTexts()).toHaveText(['A better first question'])
  await expect(page.locator('.message.user').first().getByRole('group', { name: 'Version 2 of 2' })).toBeVisible()
  // The model was asked only the new version, not the old messages after it.
  const asked = ollama.chatBodies.at(-1)!.messages.filter((m) => m.role === 'user').map((m) => m.content)
  expect(asked).toEqual(['A better first question'])

  await page.getByRole('button', { name: 'Previous version' }).click()
  await expect(userTexts()).toHaveText(['First question', 'Second question', 'Third question'])
  await expect(page.locator('.message.assistant')).toHaveCount(3)

  await restart()
  await page.locator('.recents .recent').first().click()
  await expect(userTexts()).toHaveText(['First question', 'Second question', 'Third question'])
  await page.getByRole('button', { name: 'Next version' }).click()
  await expect(userTexts()).toHaveText(['A better first question'])
  await expect(lastReply()).toContainText('Echo: A better first question')
  // Continuing the chat follows the version on screen.
  await send('And a follow-up')
  const history = ollama.chatBodies.at(-1)!.messages.filter((m) => m.role === 'user').map((m) => m.content)
  expect(history).toEqual(['A better first question', 'And a follow-up'])
  // Search only finds what is shown: the old third question is in the other version.
  await nav('Chats').click()
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('Third question')
  await expect(page.getByText('No chats match.')).toBeVisible()
})

test('rewrite: each option writes a new version of the reply, and the first stays one click away', async () => {
  await nav('New chat').click()
  await send('Explain gravity')
  const options: [string, string][] = [
    ['Shorter', 'much shorter'],
    ['Simpler', 'simpler words'],
    ['More detail', 'more detail'],
    ['In Hindi', 'in Hindi, in Devanagari script'],
    ['In English', 'in English'],
  ]
  for (const [i, [option, asked]] of options.entries()) {
    const reply = page.locator('.message.assistant').last()
    await reply.hover()
    await reply.getByRole('button', { name: 'Rewrite' }).click()
    await page.getByRole('menuitem', { name: option }).click()
    await expect(lastReply()).toContainText(asked)
    await expect(page.locator('.message.assistant').last().getByRole('group', { name: `Version ${i + 2} of ${i + 2}` })).toBeVisible()
    // The model saw the question and its earlier answer before the request.
    const turns = ollama.chatBodies.at(-1)!.messages
    expect(turns.at(-3)?.content).toBe('Explain gravity')
    expect(turns.at(-2)?.role).toBe('assistant')
  }
  await expect(page.locator('.message.assistant')).toHaveCount(1)
  for (let i = 0; i < options.length; i++) await page.locator('.message.assistant').getByRole('button', { name: 'Previous version' }).click()
  await expect(lastReply()).toHaveText('Echo: Explain gravity')
  await expect(page.locator('.message.assistant').getByRole('group', { name: 'Version 1 of 6' })).toBeVisible()
  await page.screenshot({ path: 'out/e2e/versions.png' })
})
