// Clicks Load demo data (dialog answered), then looks at Command Center, Overview, Audit.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-demoload-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false }) })
await page.getByRole('button', { name: 'Load demo data' }).click()
await page.waitForTimeout(3000)
console.log('jobs listed:', await page.locator('.job-item').count(), '| day:', (await page.locator('.jobs-date').innerText()).trim(), '| notice:', (await page.locator('.notice.ok').first().innerText().catch(() => 'none')).slice(0, 60))
await page.locator('.job-item').first().click()
await page.waitForTimeout(1500)
await page.screenshot({ path: 'scripts/dev/ui/demo-job.png' })
await page.locator('.sidebar').getByRole('button', { name: /^Overview/ }).click()
await page.waitForTimeout(1500)
console.log('overview metrics:', (await page.locator('.metric').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 50)).join(' | '))
await page.screenshot({ path: 'scripts/dev/ui/demo-overview.png' })
await page.locator('.sidebar').getByRole('button', { name: /^Audit/ }).click()
await page.waitForTimeout(1500)
console.log('audit:', (await page.locator('main, .screen').first().innerText()).replace(/\s+/g, ' ').slice(0, 220))
await app.close()
