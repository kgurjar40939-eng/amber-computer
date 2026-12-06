// Records a captioned demo of the desktop app with the real model, and saves 3:2 screenshots.
// Run after `npm run reset-sample` and `npx electron-vite build`:
//   node scripts/record-demo.mjs <output folder>
// It uses a throw-away data folder, the keys in .env, and the sample project in sample-project/.
import { _electron as electron } from '@playwright/test'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const out = resolve(process.argv[2] ?? 'demo-output')
mkdirSync(out, { recursive: true })
const SIZE = { width: 1500, height: 1000 }
const app = await electron.launch({ args: ['.'], env: { ...process.env, AMBER_USER_DATA: mkdtempSync(join(tmpdir(), 'amber-demo-')) }, recordVideo: { dir: out, size: SIZE } })
const page = await app.firstWindow()
await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s.width, s.height), SIZE)
await page.waitForTimeout(2500)

let shots = 0
const shot = async (name) => page.screenshot({ path: join(out, `${String(++shots).padStart(2, '0')}-${name}.png`) })
/** A caption bar at the bottom of the window, so the silent video explains itself. */
const caption = async (text) =>
  page.evaluate((t) => {
    let el = document.getElementById('demo-caption')
    if (!el) {
      el = document.createElement('div')
      el.id = 'demo-caption'
      el.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:1100px;padding:12px 20px;border-radius:10px;background:rgba(15,23,42,.92);color:#fff;font:600 17px Segoe UI,sans-serif;z-index:99999;pointer-events:none;box-shadow:0 8px 30px rgba(0,0,0,.25);text-align:center;line-height:1.4'
      document.body.appendChild(el)
    }
    el.textContent = t
    el.style.display = t ? 'block' : 'none'
  }, text)
/** Sidebar entries; a label may carry a count, e.g. "Approvals (4)", so it matches by its start. */
const nav = async (label) => {
  await page.locator('.sidebar').getByRole('button', { name: new RegExp(`^${label}`) }).first().click()
  await page.waitForTimeout(900)
}
const status = async () => {
  // Back on Command Center with no job open: open the newest one.
  if ((await page.locator('.job-item.active').count()) === 0 && (await page.locator('.job-item').count()) > 0) {
    await page.locator('.job-item').first().click()
    await page.waitForTimeout(500)
  }
  return (await page.locator('.job-item.active .tag').first().innerText({ timeout: 5000 }).catch(() => '?')).trim()
}
async function waitFor(regex, ms = 300000) {
  const t0 = Date.now()
  for (;;) {
    const s = await status()
    if (regex.test(s)) return s
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${regex}; status ${s}`)
    await page.waitForTimeout(1500)
  }
}
/** Waits like waitFor, but approves any email the job asks for on the way (it may ask one at a time). */
async function settle(regex, ms = 300000) {
  const t0 = Date.now()
  for (;;) {
    const s = await status()
    if (regex.test(s)) return s
    if (/approval/i.test(s)) {
      const approve = page.getByRole('button', { name: 'Approve', exact: true }).first()
      if (await approve.isVisible().catch(() => false)) {
        await approve.scrollIntoViewIfNeeded().catch(() => undefined)
        await page.waitForTimeout(1200)
        await approve.click({ timeout: 10000 }).catch(() => undefined)
        await page.waitForTimeout(1500)
        continue
      }
    }
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${regex}; status ${s}`)
    await page.waitForTimeout(1500)
  }
}
const scrollTo = async (text) => {
  await page.getByText(text, { exact: false }).first().scrollIntoViewIfNeeded().catch(() => undefined)
  await page.waitForTimeout(700)
}
const top = async () => {
  await page.locator('.chat-scroll').evaluate((el) => el.scrollTo(0, 0))
  await page.waitForTimeout(400)
}
const nextDay = async (text) => {
  await top()
  await caption(text)
  const before = await status()
  await page.getByRole('button', { name: 'Next day' }).click()
  // Give the job time to wake before reading its status again.
  for (let i = 0; i < 8 && (await status()) === before; i++) await page.waitForTimeout(1000)
  return settle(/Waiting|Done|Question/i)
}

// 1. The workspace
await caption('Amber Computer: hand a construction job to an AI agent in plain English. It plans, works, asks before anything irreversible, and cites every source.')
await page.waitForTimeout(3000)
await shot('new-job')
await nav('Overview')
await page.waitForTimeout(3500)
await shot('overview')
await nav('Command Center')

// 2. Job 1: a multi-day job with approvals
await page.getByRole('button', { name: 'Chase late submittals' }).click()
await caption('Job 1: "Chase every submittal more than a week late, update the log as vendors reply, and say which put the schedule at risk."')
await page.waitForTimeout(2500)
await shot('command-center')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await caption('Amber sets a plan, reads the submittal log, links records across files, and calls the schedule_risk specialist. Every step is logged live.')
await waitFor(/approval|Waiting|Done/i)
await caption('Sending email cannot be undone, so Amber stops: one email per late vendor, each waiting for a human. Each can run only once.')
await scrollTo('Approval #')
await page.waitForTimeout(2500)
await shot('approval-on-job')
await nav('Approvals')
await caption('The Approvals screen shows exactly what will be sent. Approve, reject, or request changes.')
await page.waitForTimeout(3000)
await shot('approvals-screen')
for (let i = 0; i < 6; i++) {
  const approve = page.getByRole('button', { name: 'Approve', exact: true }).first()
  if (!(await approve.isVisible().catch(() => false))) break
  await approve.click()
  await page.waitForTimeout(1200)
}
await nav('Command Center')
await caption('Approved: the emails go to the outbox once each. Amber now waits for replies instead of chasing again.')
await settle(/Waiting|Done|Question/i)
await page.waitForTimeout(2000)

await nextDay('Next day (day 2): a simulated file-server outage, then two vendor replies. Amber retries once, logs it, and updates the log.')
await nextDay('Day 3: a vendor replies late and moves a delivery date; another sends an email that contradicts its own submittal.')
await nextDay('Day 4: a vendor says the submittal is "attached", but the file never arrived. Amber will not mark it received.')
const final = await nextDay('Day 5: the last vendor replies. With everyone answered, Amber writes its report.')
if (!/Done/.test(final)) {
  for (let d = 6; d <= 9 && !/Done/.test(await status()); d++) await nextDay(`Day ${d}: a quiet day; Amber finishes when the date it chose to wait for arrives.`)
}
await caption('The final report: findings with exact quotes and locations, confidence scores, items at risk with what to do, and questions for a human.')
await scrollTo('Final report')
await page.waitForTimeout(3500)
await shot('report-job1')
await page.getByText('Action log (').first().click()
await scrollTo('Action log')
await caption('The action log: every model call, tool, specialist, approval, retry and wake-up, with its source.')
await page.waitForTimeout(3500)
await shot('action-log')
await top()

// 3. Job 2: specialists and a caught disagreement
await page.getByRole('button', { name: 'New job' }).click()
await page.getByRole('button', { name: 'Check the switchgear submittal' }).click()
await caption('Job 2: check the vendor submittal (PDF) against the Word specification.')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await settle(/Done|Question|Failed/i)
await caption('spec_check compares clause by clause; code verifies every quote. The vendor email that contradicts its submittal is a conflict for a human, not a finding.')
await scrollTo('Conflicts and questions')
await page.waitForTimeout(4000)
await shot('conflict-job2')
await top()

// 4. Job 3: a site photo
await page.getByRole('button', { name: 'New job' }).click()
await page.getByRole('button', { name: 'Check a delivery note photo' }).click()
await caption('Job 3: a photo of today\'s delivery note, checked against the purchase order.')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await settle(/Done|Question|Failed/i)
await caption('read_photo reads every line (unreadable lines are never guessed); delivery_check finds CT-02 two short, citing the photo and the PO row.')
await scrollTo('Final report')
await page.waitForTimeout(4000)
await shot('photo-job3')
await top()

// 5. Job 4: never prepared for it
await page.getByRole('button', { name: 'New job' }).click()
await page.getByRole('button', { name: 'POs late for the schedule' }).click()
await caption('Job 4, which Amber was never built for: "Which purchase orders will arrive after the schedule needs them, and what should we do about each?"')
await page.getByRole('button', { name: 'Start', exact: true }).click()
await settle(/Done|Question|Failed/i)
await caption('Same agent, same tools, plus memory from job 1. A PO promise that past deliveries say is unrealistic is flagged as a conflict.')
await scrollTo('Final report')
await page.waitForTimeout(4000)
await shot('report-job4')

// 6. Governance
await nav('Audit and Activity')
await caption('Audit and Activity: every governance event, searchable, with a tamper check over the whole record.')
await page.waitForTimeout(3500)
await shot('audit')
await nav('Overview')
await caption('Overview: what needs attention, and where every number comes from. Amber also runs as an MCP server for other agents.')
await page.waitForTimeout(4000)
await shot('overview-after')
await caption('')
await app.close()
console.log(`Saved video and ${shots} screenshots in ${out}`)
