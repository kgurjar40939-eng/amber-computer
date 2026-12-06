// Saves the Gemini key from .env into a throw-away profile (inside the app only), then asks Chat a question.
import { _electron as electron } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const key = (readFileSync('.env', 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)?.[1] ?? '').trim().replace(/^"|"$/g, '')
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-chatkey-')) } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
await page.waitForTimeout(2500)
await page.evaluate((k) => window.amber.providers.setKey('gemini', k), key)
await page.locator('.sidebar').getByRole('button', { name: /^Chat$/ }).click()
await page.waitForTimeout(1000)
const box = page.locator('textarea').first()
await box.fill('In one short sentence: what is a submittal on a construction project?')
await box.press('Enter')
await page.waitForTimeout(15000)
await page.screenshot({ path: 'scripts/dev/ui/chat-gemini.png' })
const text = await page.locator('main, .screen').first().innerText()
console.log(/Ollama is not running/.test(text) ? 'STILL OLLAMA' : 'answered:', text.split('\n').filter((l) => /submittal/i.test(l)).slice(-1)[0]?.slice(0, 200))
await app.close()
