import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-upshot-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await page.locator('.sidebar').getByRole('button', { name: /^Live monitor/ }).click()
await page.getByRole('button', { name: 'Check the sample file' }).click()
await page.waitForTimeout(2000)
await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
await page.locator('.file-check').scrollIntoViewIfNeeded()
await page.evaluate(() => document.querySelector('.file-check')?.scrollIntoView({ block: 'start' }))
await page.waitForTimeout(500)
await page.screenshot({ path: 'docs/screenshots/14-check-your-own-file.png' })
await app.close()
