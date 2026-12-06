import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Maths formulas, pictures, study mode and exporting a chat, against the built app.

let dataDir: string
let files: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

/** A small real PNG (red, 40 × 30), so the window can open and resize it. */
function png(width = 40, height = 30): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([220, 40, 40]))])
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
}

async function launch(): Promise<void> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir } })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
}

const useModel = (model: string): Promise<unknown> =>
  page.evaluate(([url, m]) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: m, mode: 'local' } }), [ollama.url, model])

const send = async (text: string): Promise<void> => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.getByRole('textbox', { name: 'Message' }).press('Enter')
}
const lastReply = () => page.locator('.message.assistant').last()
const openMenuItem = async (name: RegExp): Promise<void> => {
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('menuitem', { name }).click()
}
const lastUserTurn = () => [...ollama.chatBodies.at(-1)!.messages].reverse().find((m) => m.role === 'user')!

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-student-'))
  files = await mkdtemp(join(tmpdir(), 'amber-student-files-'))
  await writeFile(join(files, 'question.png'), png())
  await writeFile(join(files, 'cells.txt'), 'The mitochondria makes energy for the cell. The nucleus holds the DNA. Ribosomes build proteins.\n')
  await skipSetup(dataDir)
})
test.afterAll(() => ollama.close())

test.beforeEach(async () => {
  await launch()
  await useModel('fake:1b')
})
test.afterEach(() => app.close())

test('maths: formulas are drawn, and dollar amounts stay text', async () => {
  await send('maths please')
  const reply = lastReply()
  await expect(reply.locator('.katex').first()).toBeVisible()
  await expect(reply.locator('.katex-display')).toHaveCount(1)
  await expect(reply).toContainText('It costs $5 and $10.')
  await page.screenshot({ path: 'out/e2e/maths.png' })
})

test('pictures: attached, explained when the model cannot see them, then answered by one that can', async () => {
  await page.locator('input[aria-label="Choose files"]').setInputFiles(join(files, 'question.png'))
  await expect(page.locator('.composer-attachments .image-chip img')).toHaveCount(1)

  await send('What colour is this?')
  await expect(page.locator('.message-error').last()).toContainText("fake:1b can't see pictures")
  await expect(page.locator('.message.user .message-images img')).toHaveCount(1)
  await expect(page.locator('.composer-attachments')).toHaveCount(0)

  // A model that understands images gets the picture, resized on this PC to a JPEG.
  await useModel('vision:1b')
  await page.getByRole('button', { name: 'Regenerate' }).click()
  await expect(lastReply()).toContainText('[1 picture seen]')
  const sent = lastUserTurn().images ?? []
  expect(sent).toHaveLength(1)
  expect(Buffer.from(sent[0], 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))

  // A pasted screenshot can be sent without typing anything.
  await page.evaluate(`(() => {
    const bytes = Uint8Array.from(atob('${png(20, 20).toString('base64')}'), (c) => c.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'shot.png', { type: 'image/png' }))
    document.querySelector('textarea[aria-label="Message"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })()`)
  await expect(page.locator('.composer-attachments .image-chip img')).toHaveCount(1)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.message.user .message-body').last()).toHaveText('Look at this picture and help me with it.')
  await expect(lastReply()).toContainText('[1 picture seen]')

  // Pictures are kept with the chat: they are still there after a restart.
  await page.reload()
  await page.waitForSelector('.sidebar')
  await page.locator('.sidebar').getByText('What colour is this?').click()
  await expect(page.locator('.message.user .message-images img')).toHaveCount(2)
  await page.locator('.message-image').first().click()
  await expect(page.locator('.lightbox img')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.lightbox')).toHaveCount(0)
  await page.screenshot({ path: 'out/e2e/pictures.png' })
})

test('study mode: Amber tutors while it is on, and quizzes from attached files', async () => {
  await openMenuItem(/Study mode/)
  await expect(page.locator('.composer-attachments')).toContainText('Study mode')
  await expect(page.getByRole('button', { name: 'Quiz me on my files' })).toBeVisible()

  await page.locator('input[aria-label="Choose files"]').setInputFiles(join(files, 'cells.txt'))
  await send('Quiz me on my files')
  await expect(lastReply()).toContainText('[study seen]')
  await expect(lastReply()).toContainText('[file seen]')
  const system = ollama.chatBodies.at(-1)!.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
  expect(system).toContain('Study mode is on')
  expect(system).toContain('mitochondria')

  await page.getByRole('button', { name: 'Turn off study mode' }).click()
  await send('Thanks, that is all')
  await expect(lastReply()).toContainText('Echo: Thanks, that is all')
  await expect(lastReply()).not.toContainText('[study seen]')
})

test('export: a chat is saved as PDF, Word and Markdown', async () => {
  await send('maths please')
  await expect(lastReply().locator('.katex').first()).toBeVisible()

  const saveAs = async (name: string): Promise<string> => {
    const target = join(files, name)
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
    }, target)
    await openMenuItem(/Export this chat/)
    await expect(page.locator('.composer-hint')).toContainText(`Saved to ${target}`)
    return target
  }

  const pdf = await readFile(await saveAs('chat.pdf'))
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  expect(pdf.length).toBeGreaterThan(5000)

  const word = await readFile(await saveAs('chat.docx'))
  expect(word.subarray(0, 2).toString('latin1')).toBe('PK')

  const markdown = await readFile(await saveAs('chat.md'), 'utf8')
  expect(markdown).toContain('### You\n\nmaths please')
  expect(markdown).toContain('$$\\frac{1}{2}$$')

  // The Chats page has the same button for every chat.
  await page.getByRole('button', { name: 'Chats', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Export maths please' }).first()).toBeVisible()
})
