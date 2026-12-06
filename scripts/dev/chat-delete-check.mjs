// Sends a chat message, then deletes the chat from the sidebar Recents; opens the Chats screen.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-chat-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
page.on('dialog', (d) => d.accept())
await page.waitForTimeout(2500)
await page.locator('.sidebar').getByRole('button', { name: /^Chat$/ }).click()
await page.waitForTimeout(1000)
const box = page.locator('textarea').first()
await box.fill('Say hello in five words.')
await box.press('Enter')
for (let i = 0; i < 30 && (await page.locator('.recent-row').count()) === 0; i++) await page.waitForTimeout(1000)
await page.waitForTimeout(4000)
console.log('recent chats before:', await page.locator('.recent-row').count())
await page.locator('.recent-row').first().hover()
await page.screenshot({ path: 'scripts/dev/ui/chat-hover.png' })
await page.locator('.recent-del').first().click()
await page.waitForTimeout(1500)
console.log('recent chats after delete:', await page.locator('.recent-row').count())
await page.locator('.sidebar').getByRole('button', { name: /^Chats$/ }).click()
await page.waitForTimeout(1500)
await page.screenshot({ path: 'scripts/dev/ui/chats-screen.png' })
console.log('Chats screen title:', await page.locator('h1').first().innerText().catch(() => '?'))
await app.close()
