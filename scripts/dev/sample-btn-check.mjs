// Clicks "Sample data" with shell.openPath stubbed, and checks which folder it would open.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-btn-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await app.evaluate(({ shell }) => { globalThis.__opened = null; shell.openPath = async (p) => { globalThis.__opened = p; return '' } })
await page.getByRole('button', { name: 'Sample data', exact: true }).click()
await page.waitForTimeout(800)
console.log('opens:', await app.evaluate(() => globalThis.__opened), '| errors on screen:', await page.locator('.notice.error').count())
await page.screenshot({ path: 'scripts/dev/ui/sample-btn.png', clip: { x: 300, y: 1050, width: 360, height: 200 } })
await app.close()
