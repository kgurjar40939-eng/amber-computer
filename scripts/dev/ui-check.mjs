// Quick look at the chat-style Command Center: welcome screen, a short job, delete.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
const out = resolve(process.argv[2] ?? 'scripts/dev/ui')
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-ui-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
page.on('dialog', (d) => d.accept())
await page.waitForTimeout(2500)
await page.screenshot({ path: join(out, '1-welcome.png') })
await page.getByRole('button', { name: 'Check a delivery note photo' }).click()
await page.getByRole('button', { name: 'Start', exact: true }).click()
await page.waitForTimeout(3000)
await page.screenshot({ path: join(out, '2-working.png') })
for (let i = 0; i < 60; i++) { const t = await page.locator('.job-item.active .tag').innerText().catch(() => ''); if (/Done|Failed|Question/.test(t)) break; await page.waitForTimeout(1500) }
await page.waitForTimeout(1000)
await page.screenshot({ path: join(out, '3-done.png') })
await page.locator('.chat-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight))
await page.getByText('Action log (').click()
await page.waitForTimeout(800)
await page.screenshot({ path: join(out, '4-bottom.png') })
await page.getByRole('button', { name: 'Delete', exact: true }).click()
await page.waitForTimeout(1500)
await page.screenshot({ path: join(out, '5-deleted.png') })
console.log('jobs left:', await page.locator('.job-item').count(), '| notice:', await page.locator('.notice.ok').first().innerText().catch(() => 'none'))
await app.close()
