import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Phase 9: folder grants, the file assistant (text and PDF), attachments in chat, and the
// automation permission layer — against the built app with a stand-in Ollama.

let dataDir: string
let grant: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

/** A one-page PDF with real text, built by hand so the test needs no PDF tools. */
function tinyPdf(text: string): Buffer {
  const stream = `BT /F1 18 Tf 20 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-phase9-'))
  // Not under %TEMP%: that is inside AppData, which Amber refuses to grant.
  await mkdir(resolve('out', 'e2e-files'), { recursive: true })
  grant = await mkdtemp(resolve('out', 'e2e-files', 'grant-'))
  await mkdir(join(grant, 'Reports'))
  await writeFile(join(grant, 'Reports', 'garden.md'), '# Garden\nTomatoes go beside the lavender in March.\n')
  await writeFile(join(grant, 'scan.pdf'), tinyPdf('Quarterly tomato report'))
})

test.afterAll(() => ollama.close())

test.beforeEach(async () => {
  await skipSetup(dataDir)
  app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir } })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
  await page.evaluate((url) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: 'fake:1b', mode: 'local' } }), ollama.url)
})
test.afterEach(() => app.close())

/** Each test grants the folder itself, so it does not depend on an earlier test. */
const grantFolder = (): Promise<string[]> => page.evaluate((g) => window.amber.files.addGrant(g), grant)

test('grants: protected folders are refused, and settings cannot sneak a grant in', async () => {
  await expect(page.evaluate(() => window.amber.files.addGrant('C:\\Windows'))).rejects.toThrow(/Windows system folder/)
  await expect(page.evaluate(() => window.amber.files.addGrant('C:\\'))).rejects.toThrow(/whole drive/)
  const before = (await page.evaluate(() => window.amber.settings.get())).files.grants
  await page.evaluate(() => window.amber.settings.set({ files: { grants: ['C:\\Windows'] } } as never))
  expect((await page.evaluate(() => window.amber.settings.get())).files.grants).toEqual(before)

  const grants = await grantFolder()
  expect(grants.some((g) => g.toLowerCase() === grant.toLowerCase())).toBe(true)
  await expect(page.evaluate(() => window.amber.files.read('C:\\Windows\\win.ini'))).rejects.toThrow(/outside the folders you granted/)
})

test('files: browse, read text and PDF, summarise, and ask about a file in chat', async () => {
  await grantFolder()
  await page.getByRole('button', { name: 'Files', exact: true }).click()
  await page.getByText('Reports').click()
  await page.getByText('garden.md').click()
  await expect(page.locator('.code-block')).toContainText('Tomatoes go beside the lavender')
  await page.getByRole('button', { name: 'Summarise' }).click()
  await expect(page.getByText('Summary: a short document about tomatoes.')).toBeVisible()
  await page.screenshot({ path: 'out/e2e/files.png' })

  const pdf = await page.evaluate((p) => window.amber.files.read(p), join(grant, 'scan.pdf'))
  expect(pdf).toMatchObject({ kind: 'pdf', pages: 1 })
  expect(pdf.text).toContain('Quarterly tomato report')

  await page.getByRole('button', { name: 'Ask about it in chat' }).click()
  await expect(page.locator('.composer .source-chip')).toContainText('garden.md')
  await page.getByRole('textbox', { name: 'Message' }).fill('When do the tomatoes go in?')
  await page.getByRole('textbox', { name: 'Message' }).press('Enter')
  await expect(page.locator('.message.assistant .message-body').last()).toContainText('[file seen]')
  await expect(page.locator('.message.user .source-chip').last()).toContainText('garden.md')
  expect(ollama.chatBodies.at(-1)!.messages.some((m) => m.content.includes('Tomatoes go beside the lavender'))).toBe(true)
  await page.screenshot({ path: 'out/e2e/chat-file.png' })
})

test('automation: off by default, proposals only, refused steps never run, emergency stop works', async () => {
  await grantFolder()
  await expect(page.evaluate(() => window.amber.automation.draft('make a to-do list'))).rejects.toThrow(/switched off/)

  await page.evaluate(() => window.amber.settings.set({ automation: { enabled: true } }))
  await page.getByRole('button', { name: 'Automation', exact: true }).click()
  await page.getByRole('textbox', { name: 'Task' }).fill('Make a to-do list and show my files')
  await page.getByRole('button', { name: 'Draft steps' }).click()

  const cards = page.locator('section.card[aria-label]')
  await expect(cards).toHaveCount(4)
  // Nothing ran just because it was proposed.
  expect(existsSync(join(grant, 'todo.txt'))).toBe(false)
  await expect(cards.nth(2)).toContainText('Amber will not run this: this command mentions the Windows system folder')
  await expect(cards.nth(3)).toContainText('only http and https links can be opened')
  await expect(cards.nth(2).getByRole('button', { name: 'Run' })).toBeDisabled()
  await page.screenshot({ path: 'out/e2e/automation.png' })

  await cards.nth(0).getByRole('button', { name: 'Run' }).click()
  await expect(cards.nth(0)).toContainText('Created')
  expect(await readFile(join(grant, 'todo.txt'), 'utf8')).toBe('Buy milk')
  await cards.nth(1).getByRole('button', { name: 'Run' }).click()
  await expect(cards.nth(1).locator('.code-block')).toContainText('todo.txt')

  // Running the same file step again must not overwrite.
  const again = await page.evaluate((g) => window.amber.automation.run({ id: 'x', type: 'write_file', why: '', path: `${g}\\todo.txt`, content: 'changed', blocked: null }).catch((e: Error) => e.message), grant)
  expect(again).toMatch(/already exists/)

  // A long command is killed by the emergency stop.
  const started = Date.now()
  const long = page.evaluate((g) => window.amber.automation.run({ id: 'y', type: 'run_command', why: '', command: 'Start-Sleep -Seconds 60', cwd: g, blocked: null }), grant)
  await new Promise((r) => setTimeout(r, 1500))
  await page.evaluate(() => window.amber.automation.stop())
  const result = await long
  expect(result.ok).toBe(false)
  expect(result.output).toContain('[stopped]')
  expect(Date.now() - started).toBeLessThan(15_000)

  const log = await page.evaluate(() => window.amber.app.activity(50))
  expect(log.some((e) => e.kind === 'automation' && e.detail.startsWith('Emergency stop'))).toBe(true)
})

test('coding agents are listed with an honest status', async () => {
  await page.getByRole('button', { name: 'Agents', exact: true }).click()
  await expect(page.getByText('Claude Code', { exact: true })).toBeVisible()
  await expect(page.getByText('OpenCode', { exact: true })).toBeVisible()
  const agents = await page.evaluate(() => window.amber.agents.codingAgents())
  expect(agents.map((a) => a.id)).toEqual(['claude', 'codex', 'opencode'])
})
