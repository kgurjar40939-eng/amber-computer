import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Documents with citations, web search, custom instructions, projects, edit & resend (versions),
// reasoning, quick chat, dictation and first-run setup, against the built app.

let dataDir: string
let files: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

/** A zip with stored (uncompressed) entries, which is all a .docx needs to be readable. */
function storedZip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name, 'utf8')
    const data = Buffer.from(text, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    centrals.push(central, nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const paragraph = (text: string, style?: string): string =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`
const docx = storedZip({
  'word/styles.xml': `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`,
  'word/document.xml': `<w:document xmlns:w="${W}"><w:body>${paragraph('Watering', 'Heading1')}${paragraph(
    'Water the courgettes every second morning, before the sun reaches the balcony.',
  )}</w:body></w:document>`,
})

async function launch(dir = dataDir, extraEnv: Record<string, string> = {}): Promise<void> {
  app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      AMBER_USER_DATA: dir,
      AMBER_TEST_SEARCH_URL: `${ollama.url}/search`,
      AMBER_TEST_WIKIPEDIA_URL: `${ollama.url}/w/api.php`,
      ...extraEnv,
    },
  })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
}

const useFakeOllama = (model = 'fake:1b'): Promise<unknown> =>
  page.evaluate(([url, m]) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: m, mode: 'local', thinking: 'on' } }), [ollama.url, model])

const send = async (text: string): Promise<void> => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.getByRole('textbox', { name: 'Message' }).press('Enter')
}
const lastReply = () => page.locator('.message.assistant .message-body').last()
const lastSystemPrompt = (): string =>
  ollama.chatBodies
    .at(-1)!
    .messages.filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n')

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-new-'))
  files = await mkdtemp(join(tmpdir(), 'amber-new-files-'))
  await writeFile(join(files, 'balcony.docx'), docx)
  await writeFile(join(files, 'harvest.csv'), 'Crop,Kilos\nCourgettes,4\nTomatoes,7\n')
  await writeFile(join(files, 'seeds.txt'), 'Sow the basil seeds in April, indoors, on the window sill.\n')
})
test.afterAll(() => ollama.close())

test.describe('with Amber set up', () => {
  test.beforeEach(async () => {
    await skipSetup(dataDir)
    await launch()
    await useFakeOllama()
  })
  test.afterEach(() => app.close())

  test('documents: Word and CSV files are read in the app and the answer cites them', async () => {
    await page.locator('input[aria-label="Choose files"]').setInputFiles([join(files, 'balcony.docx'), join(files, 'harvest.csv')])
    const attached = page.locator('.composer-attachments .source-chip')
    await expect(attached).toHaveCount(2)
    await expect(attached.first()).toContainText('balcony.docx')

    await send('According to the document, how often do I water the courgettes?')
    await expect(lastReply()).toContainText('[file seen]')
    expect(lastSystemPrompt()).toContain('Water the courgettes every second morning')
    expect(lastSystemPrompt()).toContain('id="S1"')
    // The cited passage is listed under the answer with where it came from.
    const cited = page.locator('.message.assistant .source-chip.static').first()
    await expect(cited).toContainText('balcony.docx')
    await expect(cited).toContainText('Watering')
    // The user's message shows what was attached, and the composer is empty again.
    await expect(page.locator('.message.user [aria-label="Attached documents"]').last()).toContainText('harvest.csv')
    await expect(page.locator('.composer-attachments')).toHaveCount(0)

    // A follow-up in the same chat still has the documents.
    await send('And how many kilos of tomatoes are in the spreadsheet?')
    await expect(lastReply()).toContainText('[file seen]')
    expect(lastSystemPrompt()).toContain('Tomatoes')
    await page.screenshot({ path: 'out/e2e/documents.png' })
  })

  test('documents: dropping a file on the chat attaches it', async () => {
    // Runs in the page (this file is type-checked without browser types, hence the string).
    await page.evaluate(`(() => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(['Prune the roses in February.'], 'roses.txt', { type: 'text/plain' }))
      document.querySelector('.chat').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
    })()`)
    await expect(page.locator('.composer-attachments .source-chip')).toContainText('roses.txt')
  })

  test('web search: off until chosen, then the answer uses the pages it read and lists them', async () => {
    await send('What is the capital of India?')
    await expect(lastReply()).toContainText('Echo: What is the capital of India?')
    await expect(lastReply()).not.toContainText('[web seen]')

    await page.getByRole('button', { name: 'More options' }).click()
    await page.getByRole('menuitem', { name: /Search the web/ }).click()
    await expect(page.locator('.composer-attachments')).toContainText('Web search')
    await send('What is the capital of India today?')
    await expect(lastReply()).toContainText('[web seen]')
    expect(lastSystemPrompt()).toContain('home to more than 30 million people')
    // Menus and other page clutter are dropped before the text reaches the model.
    expect(lastSystemPrompt()).not.toContain('Site menu')
    const chip = page.locator('.message.assistant .source-chip').last()
    await expect(chip).toContainText('New Delhi facts')
    await expect(chip).toContainText('127.0.0.1')
    await page.screenshot({ path: 'out/e2e/web-search.png' })
  })

  test('web search: when DuckDuckGo asks for a human check, Amber uses Wikipedia and says so', async () => {
    await page.getByRole('button', { name: 'More options' }).click()
    await page.getByRole('menuitem', { name: /Search the web/ }).click()
    await send('humancheck who won the last cricket world cup?')
    await expect(lastReply()).toContainText('[web seen]')
    expect(lastSystemPrompt()).toContain('Australia won the 2023 Cricket World Cup')
    await expect(page.locator('.message.assistant .source-chip').last()).toContainText('Cricket World Cup')
    // A quiet note under the answer, not an error.
    await expect(page.locator('.message.assistant .message-note').last()).toContainText('Only Wikipedia was searched')
  })

  test('custom instructions are followed in every chat', async () => {
    await page.getByRole('button', { name: 'Settings' }).click()
    const box = page.getByRole('textbox', { name: 'Custom instructions' })
    await box.fill('Call me Captain and keep answers short.')
    await box.blur()
    await expect(page.getByText('Saved.')).toBeVisible()
    await page.getByRole('button', { name: 'New chat' }).click()
    await send('hello')
    await expect(lastReply()).toContainText('[instructions seen]')
    expect(lastSystemPrompt()).toContain('Call me Captain and keep answers short.')
    await page.evaluate(() => window.amber.settings.set({ profile: { instructions: '' } }))
  })

  test('projects: chats share the project instructions and documents', async () => {
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await page.getByRole('button', { name: 'New project' }).click()
    await page.getByRole('textbox', { name: 'New project name' }).fill('Balcony garden')
    await page.getByRole('textbox', { name: 'New project name' }).press('Enter')
    await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue('Balcony garden')

    const instructions = page.getByRole('textbox', { name: 'Project instructions' })
    await instructions.fill('I grow vegetables on a small balcony in Delhi.')
    await instructions.blur()
    await page.locator('input[aria-label="Choose project documents"]').setInputFiles(join(files, 'seeds.txt'))
    await expect(page.getByText('seeds.txt')).toBeVisible()

    await page.getByRole('button', { name: 'New chat in this project' }).click()
    await expect(page.getByText('New chat in Balcony garden')).toBeVisible()
    await send('When should I sow the basil seeds?')
    await expect(lastReply()).toContainText('[project seen]')
    await expect(lastReply()).toContainText('[file seen]')
    expect(lastSystemPrompt()).toContain('I grow vegetables on a small balcony in Delhi.')
    expect(lastSystemPrompt()).toContain('Sow the basil seeds in April')
    await expect(page.getByText('In project Balcony garden')).toBeVisible()

    // The project lists its chat.
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await expect(page.locator('.preset').first()).toContainText('1 chat, 1 document')
    await page.screenshot({ path: 'out/e2e/projects.png' })
  })

  test('edit & resend: the new version is answered and the first one is kept', async () => {
    await page.getByRole('button', { name: 'New chat' }).click()
    await send('first try')
    await expect(lastReply()).toContainText('Echo: first try')
    await page.locator('.message.user').last().hover()
    await page.getByRole('button', { name: 'Edit message' }).click()
    await page.getByRole('textbox', { name: 'Edit your message' }).fill('second try')
    await page.locator('.message.user.editing').getByRole('button', { name: 'Send' }).click()
    await expect(lastReply()).toContainText('Echo: second try')
    await expect(page.locator('.message.user')).toHaveCount(1)
    await expect(page.locator('.message.assistant')).toHaveCount(1)
    // The chat is retitled, since it was the first message, and the first try is still there.
    await expect(page.locator('.sidebar')).toContainText('second try')
    await expect(page.locator('.message.user').getByRole('group', { name: 'Version 2 of 2' })).toBeVisible()
  })

  test('reasoning is shown, folded, for models that think, and can be turned off', async () => {
    await useFakeOllama('think:1b')
    await page.getByRole('button', { name: 'New chat' }).click()
    await send('What is 2 + 2?')
    await expect(lastReply()).toContainText('Echo: What is 2 + 2?')
    const reasoning = page.locator('.message.assistant .reasoning').last()
    await expect(reasoning).toContainText('Reasoning')
    await expect(reasoning).not.toHaveAttribute('open', '')
    await reasoning.locator('summary').click()
    await expect(reasoning.locator('.reasoning-body')).toHaveText('Adding two and two.')
    expect(ollama.chatBodies.at(-1)).toMatchObject({ think: true })
    // It is saved with the message.
    await page.reload()
    await page.locator('.sidebar').getByText('What is 2 + 2?').click()
    await expect(page.locator('.message.assistant .reasoning').last()).toContainText('Reasoning')

    await page.evaluate(() => window.amber.settings.set({ ai: { thinking: 'off' } }))
    await send('And 3 + 3?')
    await expect(lastReply()).toContainText('Echo: And 3 + 3?')
    // Told not to think (left out, a thinking model would think anyway), and nothing is shown.
    expect(ollama.chatBodies.at(-1)).toMatchObject({ think: false })
    await expect(page.locator('.message.assistant').last().locator('.reasoning')).toHaveCount(0)
    // Models that cannot think are never asked to.
    await useFakeOllama('fake:1b')
    await send('And 4 + 4?')
    await expect(lastReply()).toContainText('Echo: And 4 + 4?')
    expect(ollama.chatBodies.at(-1)!).not.toHaveProperty('think')
  })

  test('dictation asks for the voice download first', async () => {
    await page.getByRole('button', { name: 'Dictate' }).click()
    await expect(page.locator('.composer-hint')).toContainText('Download the voice engine')
  })

  test('quick chat: the shortcut follows the setting, and the small window chats', async () => {
    const registered = (accelerator: string) => app.evaluate(({ globalShortcut }, a) => globalShortcut.isRegistered(a), accelerator)
    await page.evaluate(() => window.amber.settings.set({ quick: { hotkey: 'Ctrl+Shift+Space' } }))
    await expect.poll(() => registered('CommandOrControl+Shift+Space')).toBe(true)
    await page.evaluate(() => window.amber.settings.set({ quick: { hotkey: 'off' } }))
    await expect.poll(() => registered('CommandOrControl+Shift+Space')).toBe(false)

    // The quick window is the same page opened with #quick.
    await page.evaluate(`location.hash = 'quick'; location.reload()`)
    await page.waitForSelector('body.quick-window .quick')
    await send('quick question')
    await expect(page.locator('.quick .message.assistant').last()).toContainText('Echo: quick question')
    await page.screenshot({ path: 'out/e2e/quick-chat.png' })
    await page.evaluate(() => window.amber.settings.set({ quick: { hotkey: 'Ctrl+Alt+Space' } }))
  })
})

test('first-run setup: walks through the engine and model, then gets out of the way', async () => {
  const fresh = await mkdtemp(join(tmpdir(), 'amber-setup-'))
  await launch(fresh)
  const dialog = page.getByRole('dialog', { name: 'Welcome to Amber' })
  await expect(dialog).toBeVisible()
  await page.evaluate((url) => window.amber.settings.set({ ai: { ollamaUrl: url } }), ollama.url)
  await dialog.getByRole('button', { name: 'Get started' }).click()
  await expect(dialog.getByText('Ollama is installed and running.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('You already have fake:1b.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('button', { name: /Download voice/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Skip for now' }).click()
  await expect(dialog.getByText('Ctrl + Alt + Space')).toBeVisible()
  await page.screenshot({ path: 'out/e2e/setup.png' })
  await dialog.getByRole('button', { name: 'Start chatting' }).click()
  await expect(dialog).toHaveCount(0)
  expect((await page.evaluate(() => window.amber.settings.get())).onboarded).toBe(true)

  // It does not come back.
  await app.close()
  await launch(fresh)
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Welcome to Amber' })).toHaveCount(0)
  await app.close()
})
