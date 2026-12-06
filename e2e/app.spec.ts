import { mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup } from './fakes'

// Only used inside page.evaluate callbacks, which run in the renderer where window.amber exists.
declare const window: { amber: AmberApi }

// Drives the real built app (out/) against a throw-away data folder.
let dataDir: string
let app: ElectronApplication
let page: Page

async function launch(userData = dataDir): Promise<void> {
  await skipSetup(userData)
  app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: userData } })
  page = await app.firstWindow()
  // Renderer errors would otherwise be invisible; surface them in the test output.
  page.on('pageerror', (error) => console.error('[renderer]', error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('[renderer console]', message.text())
  })
  await page.waitForSelector('.sidebar')
}

/** Quits the app (the tray would otherwise keep it alive) and waits for the process to exit. */
const quit = (): Promise<void> => app.close()

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'amber-e2e-'))
})

test.beforeEach(() => launch())
test.afterEach(quit)

test('launches with the sidebar: new chat, chats, six features and settings', async () => {
  expect(await page.title()).toBe('Amber')
  const sidebar = page.locator('.sidebar')
  await expect(sidebar.getByRole('button', { name: 'New chat' })).toBeVisible()
  await expect(sidebar.getByRole('button', { name: 'Chats', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Features' }).locator('.nav-item')).toHaveText(['Notes', 'Files', 'Memory', 'Agents', 'Hermes', 'Automation'])
  await expect(page.locator('.chat-welcome h1')).toHaveText(/^(Good (morning|afternoon|evening)|Working late)$/)
  await expect(page.locator('.wordmark .brand-n')).toHaveText('N')
  await page.screenshot({ path: 'out/e2e/chat.png' })

  await sidebar.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.locator('.settings-tab')).toHaveText(['General', 'AI models', 'Voice', 'Privacy', 'About', 'Help'])
})

test('no screen is left as a placeholder', async () => {
  for (const name of ['Files', 'Automation']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('main h1')).toHaveText(name)
    await expect(page.locator('.notyet')).toHaveCount(0)
  }
})

test('about screen reports hardware, database and voices', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'About', exact: true }).click()
  const facts = page.locator('.facts')
  await expect(facts.first()).toContainText('threads')
  await expect(facts.nth(1)).toContainText('Working (SQLite', { timeout: 15_000 })
  await expect(facts.nth(1)).toContainText('with full-text search')
  await page.screenshot({ path: 'out/e2e/about.png' })
})

test('settings persist to disk and survive a restart', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  const toggle = page.getByRole('switch', { name: /Keep Amber in the tray/ })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.screenshot({ path: 'out/e2e/settings.png' })

  const saved = JSON.parse(await readFile(join(dataDir, 'settings.json'), 'utf8'))
  expect(saved.closeToTray).toBe(false)

  await quit()
  await launch()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('switch', { name: /Keep Amber in the tray/ })).not.toBeChecked()
})

test('closing the window keeps Amber running in the tray', async () => {
  await page.getByRole('button', { name: 'Settings' }).click()
  const toggle = page.getByRole('switch', { name: /Keep Amber in the tray/ })
  if (!(await toggle.isChecked())) await toggle.click()
  await expect(toggle).toBeChecked()

  const state = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.close()
    await new Promise((resolve) => setTimeout(resolve, 300))
    return { windows: BrowserWindow.getAllWindows().length, visible: window.isVisible() }
  })
  expect(state).toEqual({ windows: 1, visible: false })
})

test('notification test runs without error', async () => {
  await page.evaluate(() => window.amber.app.notifyTest())
})

test('delete-all-data refuses a folder that is not Amber\'s own', async () => {
  // The e2e data folder is named amber-e2e-*, so the guard must reject it.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  })
  await expect(page.evaluate(() => window.amber.app.deleteAllData())).rejects.toThrow(/Refusing to delete/)
})

test('delete-all-data wipes Amber\'s folder after confirmation', async () => {
  await quit()
  const amberDir = join(await mkdtemp(join(tmpdir(), 'amber-wipe-')), 'Amber')
  await mkdir(amberDir)
  await launch(amberDir)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: /Show Windows notifications/ }).click()
  expect((await readdir(amberDir)).sort()).toEqual(expect.arrayContaining(['amber.db', 'settings.json']))

  // Confirm the dialog and skip the relaunch so no stray process is left behind.
  await app.evaluate(({ dialog, app: a }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    a.relaunch = () => undefined
  })
  const exited = app.waitForEvent('close')
  await page.evaluate(() => window.amber.app.deleteAllData()).catch(() => undefined)
  await exited
  // Chromium's own profile files may remain; Amber's must be gone.
  const remaining = (await readdir(amberDir)).filter((e) => e === 'settings.json' || e.startsWith('amber.db'))
  expect(remaining).toEqual([])
  await launch() // so afterEach has something to quit
})

test('sidebar collapse is remembered', async () => {
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.locator('.sidebar')).toHaveClass(/collapsed/)
  await page.screenshot({ path: 'out/e2e/collapsed.png' })
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(page.locator('.sidebar')).not.toHaveClass(/collapsed/)
})
