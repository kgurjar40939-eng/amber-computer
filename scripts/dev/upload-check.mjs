// Live monitor: "Check the sample file", then "Upload a CSV" with the picker answered (the 20,000-row dataset).
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-upload-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await page.locator('.sidebar').getByRole('button', { name: /^Live monitor/ }).click()
await page.getByRole('button', { name: 'Check the sample file' }).click()
await page.waitForTimeout(2500)
console.log('sample:', (await page.locator('.file-check .live-stats').innerText()).replace(/\s+/g, ' ').slice(0, 260))
await page.screenshot({ path: 'docs/screenshots/14-check-your-own-file.png' })
const big = resolve('docs/dataset/live/site_deliveries.csv')
await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, big)
await page.getByRole('button', { name: 'Upload a CSV' }).click()
await page.waitForTimeout(4000)
console.log('upload:', (await page.locator('.file-check .live-stats').innerText()).replace(/\s+/g, ' ').slice(0, 200))
console.log('errors on screen:', await page.locator('.notice.error').count())
await app.close()
