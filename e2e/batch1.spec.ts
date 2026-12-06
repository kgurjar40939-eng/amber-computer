import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup, startFakeOllama, type FakeOllama } from './fakes'

declare const window: { amber: AmberApi }

// Version 0.13 (batch 1): saved prompts, temporary chat, find in chat, starred replies, and
// pinning, tagging, archiving, filtering and selecting chats, against the built app.

let dataDir: string
let ollama: FakeOllama
let app: ElectronApplication
let page: Page

async function launch(): Promise<void> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir } })
  page = await app.firstWindow()
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  await page.waitForSelector('.sidebar')
}

async function restart(): Promise<void> {
  await app.close()
  await launch()
}

const useFakeOllama = (): Promise<unknown> =>
  page.evaluate((url) => window.amber.settings.set({ ai: { ollamaUrl: url, localModel: 'fake:1b', mode: 'local' } }), ollama.url)

const messageBox = () => page.getByRole('textbox', { name: 'Message' })
const lastReply = () => page.locator('.message.assistant .message-body').last()
const send = async (text: string): Promise<void> => {
  await messageBox().fill(text)
  await messageBox().press('Enter')
  await expect(lastReply()).toContainText(`Echo: ${text}`)
}
const nav = (name: string) => page.getByRole('button', { name, exact: true }).first()

test.beforeAll(async () => {
  ollama = await startFakeOllama()
  dataDir = await mkdtemp(join(tmpdir(), 'amber-batch1-'))
  await skipSetup(dataDir)
})
test.afterAll(() => ollama.close())

test.beforeEach(async () => {
  await launch()
  await useFakeOllama()
})
test.afterEach(() => app.close())

test('saved prompts: "/" lists them in chat and quick chat, and edits survive a restart', async () => {
  const box = messageBox()
  const list = page.getByRole('listbox', { name: 'Saved prompts' })
  await box.fill('/trans')
  await expect(list.getByRole('option')).toHaveText([/Translate to Hindi/, /Translate to English/])
  await box.press('ArrowDown')
  await box.press('Enter')
  await expect(box).toHaveValue('Translate this into natural, everyday English:\n\n{text}')
  // The blank is selected, so typing replaces it.
  await page.keyboard.type('Namaste')
  await expect(box).toHaveValue('Translate this into natural, everyday English:\n\nNamaste')
  await expect(list).toBeHidden()
  await box.fill('/nothing like this')
  await expect(list).toContainText('No saved prompt matches')
  await box.press('Escape')
  await expect(list).toBeHidden()
  await box.fill('')

  // Add one, edit a starter and delete another on the Agents page.
  await nav('Agents').click()
  await page.getByRole('button', { name: 'Add a prompt' }).click()
  await page.getByLabel('Name').fill('Revise chapter')
  await page.getByLabel('Prompt', { exact: true }).fill('Quiz me on {chapter} with 5 questions')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Edit Summarise' }).click()
  await page.getByLabel('Name').fill('Summary please')
  await page.getByRole('button', { name: 'Save' }).click()
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Delete Make notes' }).click()
  await expect(page.getByRole('button', { name: 'Delete Make notes' })).toHaveCount(0)

  await restart()
  // The quick chat window is the same page opened with #quick.
  await page.evaluate(`location.hash = 'quick'; location.reload()`)
  await page.waitForSelector('body.quick-window .quick')
  const quickBox = messageBox()
  const quickList = page.getByRole('listbox', { name: 'Saved prompts' })
  await quickBox.fill('/summ')
  await expect(quickList.getByRole('option')).toHaveText([/Summary please/])
  await quickBox.fill('/make notes')
  await expect(quickList).toContainText('No saved prompt matches')
  await quickBox.fill('/revise')
  await quickBox.press('Enter')
  await page.keyboard.type('chapter 2')
  await expect(quickBox).toHaveValue('Quiz me on chapter 2 with 5 questions')
})

test('temporary chat: no memories, not in the chat list, exportable, and no trace in amber.db after a restart', async () => {
  // A pinned memory is used by every normal chat.
  await page.evaluate(async () => {
    const memory = await window.amber.memory.add('My favourite fruit is mango', 'preference')
    await window.amber.memory.update(memory.id, { pinned: true })
  })
  await send('what is my favourite fruit')
  await expect(lastReply()).toContainText('[memory seen]')

  await nav('New chat').click()
  await page.getByRole('switch', { name: 'Temporary chat' }).click()
  await expect(page.getByRole('status')).toContainText('Temporary chat: not saved')
  await page.screenshot({ path: 'out/e2e/temporary-chat-start.png' })
  await send('Remember that my locker code is zebra 4417')
  await expect(lastReply()).not.toContainText('[memory seen]')
  await expect(page.getByText('Remembered:')).toHaveCount(0)
  await expect(page.locator('.recents')).not.toContainText('zebra')
  await page.screenshot({ path: 'out/e2e/temporary-chat.png' })
  await page.getByRole('button', { name: 'Regenerate' }).click()
  await expect(lastReply()).toContainText('Echo: Remember that my locker code is zebra 4417')

  // Export still works while it is open.
  const target = join(dataDir, '..', `temporary-${Date.now()}.md`)
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
  }, target)
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('menuitem', { name: /Export this chat/ }).click()
  await expect(page.locator('.composer-hint')).toContainText('Saved to')
  expect(await readFile(target, 'utf8')).toContain('zebra 4417')

  const memories = await page.evaluate(() => window.amber.memory.list())
  expect(memories.map((m) => m.text).join('\n')).not.toContain('zebra')
  expect(await page.evaluate(() => window.amber.chat.list('zebra'))).toEqual([])

  await restart()
  await expect(page.getByRole('switch', { name: 'Temporary chat' })).toHaveAttribute('aria-checked', 'false')
  const stored = await Promise.all(['amber.db', 'amber.db-wal'].map((f) => readFile(join(dataDir, f)).catch(() => Buffer.alloc(0))))
  for (const bytes of stored) {
    expect(bytes.includes('zebra')).toBe(false)
    expect(bytes.includes('locker code')).toBe(false)
  }
})

test('find in this chat: Ctrl + F finds a word in an early message of a 40-message chat and scrolls to it', async () => {
  await nav('New chat').click()
  await send('Tell me about the aardvark')
  for (let i = 2; i <= 20; i++) await send(`Filler question number ${i} with enough words to take up some room on the screen`)
  await expect(page.locator('.chat-thread .message')).toHaveCount(40)
  const first = page.locator('.message.user .message-body').first()
  await expect(first).not.toBeInViewport()

  await page.keyboard.press('Control+f')
  const find = page.getByRole('textbox', { name: 'Find in this chat' })
  await expect(find).toBeFocused()
  await find.fill('AARDVARK')
  await expect(page.locator('.find-count')).toHaveText('1 of 2')
  await expect(first).toBeInViewport()
  expect(await page.evaluate("CSS.highlights.get('amber-find')?.size")).toBe(2)
  await page.screenshot({ path: 'out/e2e/find-in-chat.png' })
  await find.press('Enter')
  await expect(page.locator('.find-count')).toHaveText('2 of 2')
  await find.press('Shift+Enter')
  await expect(page.locator('.find-count')).toHaveText('1 of 2')
  await find.fill('platypus')
  await expect(page.locator('.find-count')).toHaveText('No matches')
  await find.press('Escape')
  await expect(find).toBeHidden()
  await expect(messageBox()).toBeFocused()
})

test('starred replies: kept after a restart, listed under Starred, and opened at the reply', async () => {
  await nav('New chat').click()
  await send('Which planet is the largest')
  for (let i = 2; i <= 12; i++) await send(`Another question number ${i} that fills the screen with more and more words`)
  const firstReply = page.locator('.message.assistant').first()
  await firstReply.hover()
  await firstReply.getByRole('button', { name: 'Star reply' }).click()
  await expect(firstReply.getByRole('button', { name: 'Unstar reply' })).toHaveAttribute('aria-pressed', 'true')

  await restart()
  await nav('Chats').click()
  await page.getByRole('button', { name: 'Starred', exact: true }).click()
  const item = page.locator('.list-item').filter({ hasText: 'Echo: Which planet is the largest' })
  await expect(item).toContainText('Which planet is the largest')
  await item.click()
  const reply = page.locator('.message.assistant').first()
  await expect(reply).toBeInViewport()
  await expect(reply.getByRole('button', { name: 'Unstar reply' })).toBeVisible()

  await nav('Chats').click()
  await page.getByRole('button', { name: 'Starred', exact: true }).click()
  await page.getByRole('button', { name: 'Unstar reply in Which planet is the largest' }).click()
  await expect(page.getByText('No starred replies yet')).toBeVisible()
})

test('pinned chats: first in Chats and Recents, in the same order after a restart', async () => {
  for (const title of ['Pin test alpha', 'Pin test bravo', 'Pin test charlie']) {
    await nav('New chat').click()
    await send(title)
  }
  await nav('Chats').click()
  await page.getByRole('button', { name: 'Pin Pin test alpha' }).click()
  await page.getByRole('button', { name: 'Pin Pin test bravo' }).click()
  const chatTitles = () => page.locator('.list-item .title')
  const recentTitles = () => page.locator('.recents .recent-title')
  await expect(chatTitles().nth(0)).toHaveText('Pin test bravo')
  await expect(chatTitles().nth(1)).toHaveText('Pin test alpha')
  await expect(chatTitles().nth(2)).toHaveText('Pin test charlie')

  await restart()
  await expect(recentTitles().nth(0)).toHaveText('Pin test bravo')
  await expect(recentTitles().nth(1)).toHaveText('Pin test alpha')
  await expect(page.locator('.recents .recent').nth(0).getByLabel('Pinned')).toBeVisible()
  // Using a pinned chat doesn't change the pinned order.
  await page.locator('.recents .recent').nth(1).click()
  await send('One more message in alpha')
  await expect(recentTitles().nth(0)).toHaveText('Pin test bravo')
  await nav('Chats').click()
  await expect(chatTitles().nth(0)).toHaveText('Pin test bravo')
  await expect(chatTitles().nth(1)).toHaveText('Pin test alpha')
  await page.getByRole('button', { name: 'Unpin Pin test bravo' }).click()
  await page.getByRole('button', { name: 'Unpin Pin test alpha' }).click()
  await expect(chatTitles().nth(0)).toHaveText('Pin test alpha')
})

test('tags: add, filter by tag, rename and delete, and they stay after a restart', async () => {
  for (const title of ['Tag test forces', 'Tag test recipes']) {
    await nav('New chat').click()
    await send(title)
  }
  await nav('Chats').click()
  const row = (title: string) => page.locator('.list-item').filter({ has: page.locator('.title', { hasText: title }) })
  const addTag = async (title: string, tag: string): Promise<void> => {
    await page.getByRole('button', { name: `Tags for ${title}` }).click()
    await page.getByRole('textbox', { name: 'New tag' }).fill(tag)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(row(title).locator('.tag')).toContainText([tag])
  }
  await addTag('Tag test forces', 'Physics')
  await addTag('Tag test recipes', 'Cooking')

  await page.getByRole('combobox', { name: 'Filter by tag' }).selectOption({ label: 'Physics' })
  await expect(page.locator('.list-item .title')).toHaveText(['Tag test forces'])
  await page.getByRole('combobox', { name: 'Filter by tag' }).selectOption({ label: 'Any tag' })

  await page.getByRole('button', { name: 'Manage tags' }).click()
  await page.getByRole('button', { name: 'Rename tag Physics' }).click()
  await page.getByRole('textbox', { name: 'New name for Physics' }).fill('Science')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(row('Tag test forces').locator('.tag')).toHaveText(['Science'])
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('It is on 1 chat; the chats themselves stay.')
    void dialog.accept()
  })
  await page.getByRole('button', { name: 'Delete tag Cooking' }).click()
  await expect(row('Tag test recipes')).toBeVisible()
  await expect(row('Tag test recipes').locator('.tag')).toHaveCount(0)

  await restart()
  await nav('Chats').click()
  await expect(row('Tag test forces').locator('.tag')).toHaveText(['Science'])
  await page.getByRole('combobox', { name: 'Filter by tag' }).selectOption({ label: 'Science' })
  await expect(page.locator('.list-item .title')).toHaveText(['Tag test forces'])
  await page.screenshot({ path: 'out/e2e/tags.png' })
})

test('archive: hidden from Recents and the list, searchable under Archived, and restored', async () => {
  await nav('New chat').click()
  await send('Archive test about zucchini')
  await nav('Chats').click()
  await page.getByRole('button', { name: 'Archive Archive test about zucchini' }).click()
  await expect(page.locator('.list-item .title', { hasText: 'Archive test about zucchini' })).toHaveCount(0)
  await expect(page.locator('.recents')).not.toContainText('zucchini')
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('zucchini')
  await expect(page.getByText('No chats match.')).toBeVisible()

  await restart()
  await nav('Chats').click()
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('zucchini')
  await expect(page.locator('.list-item .title')).toHaveText(['Archive test about zucchini'])
  await page.getByRole('button', { name: 'Restore Archive test about zucchini' }).click()
  await expect(page.locator('.list-item .title')).toHaveCount(0)
  await page.getByRole('button', { name: 'All chats', exact: true }).click()
  await expect(page.locator('.list-item .title', { hasText: 'Archive test about zucchini' })).toBeVisible()
  await expect(page.locator('.recents')).toContainText('zucchini')
})

test('filters: date, model, project and attachments narrow the chat list, together with search', async () => {
  const sendVia = (request: Parameters<AmberApi['chat']['send']>[0]) =>
    page.evaluate(async (r) => {
      const { conversationId } = await window.amber.chat.send(r)
      return conversationId
    }, request)
  const project = await page.evaluate(() => window.amber.projects.create('Filter project'))
  const inProject = await sendVia({ conversationId: null, text: 'Filter test in project', via: 'text', target: 'amber', projectId: project.id })
  const withDocument = await sendVia({
    conversationId: null,
    text: 'Filter test with document',
    via: 'text',
    target: 'amber',
    documents: [{ name: 'notes.txt', kind: 'text', unitCount: 1, sections: [{ page: 1, location: 'line 1', text: 'Sunflowers need sun.' }] }],
  })
  for (const id of [inProject, withDocument]) {
    await expect.poll(() => page.evaluate((c) => window.amber.chat.get(c).then((d) => d?.messages.length), id)).toBe(2)
  }

  await nav('Chats').click()
  const titles = page.locator('.list-item .title')
  const filter = (name: string) => page.getByRole('combobox', { name })
  await filter('Filter by attachments').selectOption({ label: 'With documents' })
  await expect(titles).toHaveText(['Filter test with document'])
  await filter('Filter by attachments').selectOption({ label: 'With pictures' })
  await expect(page.getByText('No chats match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()

  await filter('Filter by project').selectOption({ label: 'Filter project' })
  await expect(titles).toHaveText(['Filter test in project'])
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('document')
  await expect(page.getByText('No chats match.')).toBeVisible()
  await page.getByRole('textbox', { name: 'Search conversations' }).fill('')
  await page.getByRole('button', { name: 'Clear filters' }).click()

  await filter('Filter by model').selectOption({ label: 'fake:1b' })
  await filter('Filter by date').selectOption({ label: 'Today' })
  await expect(titles.filter({ hasText: 'Filter test with document' })).toHaveCount(1)
  await filter('Filter by date').selectOption({ label: 'Older than 30 days' })
  await expect(page.getByText('No chats match.')).toBeVisible()
  await page.screenshot({ path: 'out/e2e/filters.png' })
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(titles.filter({ hasText: 'Filter test in project' })).toHaveCount(1)
})

test('select many: move, tag, export, archive, restore and delete 3 chats at once', async () => {
  const project = await page.evaluate(() => window.amber.projects.create('Bulk project'))
  for (const title of ['Bulk one', 'Bulk two', 'Bulk three']) {
    await nav('New chat').click()
    await send(title)
  }
  await nav('Chats').click()
  const search = page.getByRole('textbox', { name: 'Search conversations' })
  const notice = page.locator('.notice.ok')
  const bar = page.getByRole('toolbar', { name: 'Selected chats' })
  await search.fill('Bulk')
  await expect(page.locator('.list-item .title')).toHaveCount(3)
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Bulk two' }).check()
  await expect(bar).toContainText('1 chat selected')
  await bar.getByRole('button', { name: 'Select all' }).click()
  await expect(bar).toContainText('3 chats selected')

  await bar.getByRole('button', { name: 'Move to project' }).click()
  await page.getByRole('menuitem', { name: 'Bulk project' }).click()
  await expect(notice).toHaveText('Moved 3 chats to Bulk project.')
  expect(await page.evaluate((id) => window.amber.chat.list('', { projectId: id }).then((l) => l.length), project.id)).toBe(3)

  await bar.getByRole('button', { name: 'Tag selected chats' }).click()
  await page.getByRole('textbox', { name: 'New tag for selected chats' }).fill('Bulk tag')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(notice).toHaveText('Tagged 3 chats “Bulk tag”.')
  await expect(page.locator('.list-item .tag', { hasText: 'Bulk tag' })).toHaveCount(3)

  const folder = await mkdtemp(join(tmpdir(), 'amber-bulk-export-'))
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, folder)
  await bar.getByRole('button', { name: 'Export' }).click()
  await expect(notice).toHaveText(`Saved 3 Markdown files to ${folder}`)
  expect((await readdir(folder)).sort()).toEqual(['Bulk one.md', 'Bulk three.md', 'Bulk two.md'])

  await bar.getByRole('button', { name: 'Archive' }).click()
  await expect(notice).toHaveText('Archived 3 chats. Find them under Archived.')
  await expect(page.locator('.list-item .title')).toHaveCount(0)
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  await search.fill('Bulk')
  await expect(page.locator('.list-item .title')).toHaveCount(3)
  await bar.getByRole('button', { name: 'Select all' }).click()
  await bar.getByRole('button', { name: 'Restore' }).click()
  await expect(notice).toHaveText('Restored 3 chats.')

  await page.getByRole('button', { name: 'All chats', exact: true }).click()
  await search.fill('Bulk')
  await expect(page.locator('.list-item .title')).toHaveCount(3)
  await bar.getByRole('button', { name: 'Select all' }).click()
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toBe('Delete 3 chats? This cannot be undone.')
    void dialog.accept()
  })
  await page.screenshot({ path: 'out/e2e/select-many.png' })
  await bar.getByRole('button', { name: 'Delete' }).click()
  await expect(notice).toHaveText('Deleted 3 chats.')
  await expect(page.getByText('No chats match.')).toBeVisible()
  expect(await page.evaluate(() => window.amber.chat.list('Bulk'))).toEqual([])
})
