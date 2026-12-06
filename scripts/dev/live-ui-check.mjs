// Live monitor: Start (fast), watch, Stop; then check Overview and Audit picked it up.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-live-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await page.locator('.sidebar').getByRole('button', { name: /^Live monitor/ }).click()
await page.waitForTimeout(800)
await page.locator('select[aria-label="Speed"]').selectOption('fast')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await page.waitForTimeout(9000)
await page.screenshot({ path: 'scripts/dev/ui/live-running.png' })
await page.getByRole('button', { name: 'Stop', exact: true }).click()
await page.waitForTimeout(600)
const stats = await page.locator('.live-stats').innerText()
console.log('stats:', stats.replace(/\s+/g, ' ').slice(0, 300))
console.log('state:', (await page.locator('.live-state').innerText()).replace(/\s+/g, ' '))
await page.locator('.sidebar').getByRole('button', { name: /^Overview/ }).click()
await page.waitForTimeout(1500)
console.log('overview has live metric:', (await page.getByText('Site deliveries flagged (live monitor)').count()) > 0)
await page.locator('.sidebar').getByRole('button', { name: /^Audit/ }).click()
await page.waitForTimeout(1500)
const audit = await page.locator('main, .screen').first().innerText()
console.log('audit mentions live.flagged:', /live\.flagged/.test(audit), '| live.started:', /live\.started/.test(audit))
await page.screenshot({ path: 'scripts/dev/ui/live-audit.png' })
await app.close()
