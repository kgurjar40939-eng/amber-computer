import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-liveshot-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await page.locator('.sidebar').getByRole('button', { name: /^Live monitor/ }).click()
await page.locator('select[aria-label="Speed"]').selectOption('fast')
await page.getByRole('button', { name: 'Start', exact: true }).click()
for (let i = 0; i < 80; i++) { await page.waitForTimeout(250); const t = await page.locator('.live-table tbody tr').first().getAttribute('class'); if (i > 40 && t === 'flagged') break }
await page.screenshot({ path: 'docs/screenshots/13-live-monitor.png' })
await page.getByRole('button', { name: 'Stop', exact: true }).click()
await app.close()
