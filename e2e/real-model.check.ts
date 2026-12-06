import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import type { AmberApi } from '../src/shared/types'
import { skipSetup } from './fakes'

declare const window: { amber: AmberApi }

// A manual check against the real local model (not part of the normal test run: the file name
// does not end in .spec.ts). Run with: npx playwright test e2e/real-model.check.ts --config ...

test.setTimeout(600_000)

test('real qwen2.5:3b: a maths answer renders, and study mode quizzes from a file', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'amber-real-'))
  const files = await mkdtemp(join(tmpdir(), 'amber-real-files-'))
  await writeFile(join(files, 'cells.txt'), 'The mitochondria makes energy for the cell. The nucleus holds the DNA. Ribosomes build proteins. The cell membrane controls what enters and leaves the cell.\n')
  await skipSetup(dataDir)
  const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir } })
  const page = await app.firstWindow()
  await page.waitForSelector('.sidebar')
  await page.evaluate(() => window.amber.settings.set({ ai: { ollamaUrl: 'http://127.0.0.1:11434', localModel: 'qwen2.5:3b', mode: 'local' } }))
  const box = page.getByRole('textbox', { name: 'Message' })
  const reply = page.locator('.message.assistant').last()
  const idle = page.getByRole('button', { name: 'Send' })

  const started = Date.now()
  await box.fill('Give the quadratic formula and solve x^2 - 5x + 6 = 0. Keep it short.')
  await box.press('Enter')
  await expect(idle).toBeVisible({ timeout: 300_000 })
  await expect(reply.locator('.katex').first()).toBeVisible()
  console.log(`maths answer in ${Math.round((Date.now() - started) / 1000)} s, formulas drawn: ${await reply.locator('.katex').count()}`)
  console.log((await reply.locator('.message-body').innerText()).slice(0, 600))
  await page.screenshot({ path: 'out/real-maths.png' })

  await page.getByRole('button', { name: 'New chat' }).first().click()
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('menuitem', { name: /Study mode/ }).click()
  await page.locator('input[aria-label="Choose files"]').setInputFiles(join(files, 'cells.txt'))
  const quizStart = Date.now()
  await box.fill('Quiz me on my files')
  await box.press('Enter')
  await expect(idle).toBeVisible({ timeout: 300_000 })
  console.log(`quiz answer in ${Math.round((Date.now() - quizStart) / 1000)} s`)
  console.log((await reply.locator('.message-body').innerText()).slice(0, 600))
  await page.screenshot({ path: 'out/real-quiz.png' })
  await app.close()
})

test('real qwen2.5:3b: a saved prompt, and a temporary chat that leaves nothing behind', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'amber-real-'))
  await skipSetup(dataDir)
  const launch = async () => {
    const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: dataDir } })
    const page = await app.firstWindow()
    await page.waitForSelector('.sidebar')
    return { app, page }
  }
  let { app, page } = await launch()
  await page.evaluate(() => window.amber.settings.set({ ai: { ollamaUrl: 'http://127.0.0.1:11434', localModel: 'qwen2.5:3b', mode: 'local' } }))
  const box = page.getByRole('textbox', { name: 'Message' })
  const reply = page.locator('.message.assistant').last()
  const idle = page.getByRole('button', { name: 'Send' })

  // A saved prompt from the "/" menu, with its blank filled in.
  await box.fill('/explain')
  await box.press('Enter')
  await page.keyboard.type('photosynthesis')
  console.log(`prompt sent: ${await box.inputValue()}`)
  let started = Date.now()
  await box.press('Enter')
  await expect(idle).toBeVisible({ timeout: 300_000 })
  console.log(`saved prompt answered in ${Math.round((Date.now() - started) / 1000)} s`)
  console.log((await reply.locator('.message-body').innerText()).slice(0, 400))

  // A temporary chat with a "remember" request: answered, but nothing is kept.
  await page.getByRole('button', { name: 'New chat' }).first().click()
  await page.getByRole('switch', { name: 'Temporary chat' }).click()
  started = Date.now()
  await box.fill('Remember that my bike lock code is 7391. What is a good way to remember a four-digit number?')
  await box.press('Enter')
  await expect(idle).toBeVisible({ timeout: 300_000 })
  console.log(`temporary chat answered in ${Math.round((Date.now() - started) / 1000)} s`)
  console.log((await reply.locator('.message-body').innerText()).slice(0, 400))
  await page.screenshot({ path: 'out/real-temporary.png' })
  expect(await page.evaluate(() => window.amber.memory.list())).toEqual([])
  await app.close()
  ;({ app, page } = await launch())
  const stored = await Promise.all(['amber.db', 'amber.db-wal'].map((f) => readFile(join(dataDir, f)).catch(() => Buffer.alloc(0))))
  expect(stored.some((bytes) => bytes.includes('7391') || bytes.includes('bike lock'))).toBe(false)
  console.log('temporary chat: nothing in amber.db after a restart')
  await app.close()
})
