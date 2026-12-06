// Checks Reset sample data in the packaged app (dist/win-unpacked), with the confirm dialog answered.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ executablePath: 'dist/win-unpacked/Amber Computer.exe', env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-reset-')) } })
const page = await app.firstWindow()
await page.waitForTimeout(3000)
const day = async () => (await page.locator('.jobs-date').innerText()).trim()
console.log('start:', await day())
await page.getByRole('button', { name: 'Next day' }).click()
await page.waitForTimeout(1500)
await page.getByRole('button', { name: 'Next day' }).click()
await page.waitForTimeout(1500)
console.log('after 2 x Next day:', await day())
await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false }) })
await page.getByRole('button', { name: 'Reset sample data' }).click()
await page.waitForTimeout(4000)
console.log('after reset:', await day(), '| notice:', await page.locator('.notice.ok').first().innerText().catch(() => 'none'), '| errors:', await page.locator('.notice.error').count())
await page.getByRole('button', { name: 'Next day' }).click()
await page.waitForTimeout(1500)
console.log('agent works after reset (Next day):', await day())
await app.close()
