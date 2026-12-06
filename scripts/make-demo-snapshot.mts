// Records a full real run as demo data: npm run make-demo-snapshot
// On a fresh copy of the sample project (day 1) and a fresh jobs database, with the real model:
// job 1 over days 1-5 (emails approved, as a project manager would), then the other seven example
// jobs, then one job left waiting for approval. The result (database + project folder) is saved in
// demo-snapshot/, which the app's "Load demo data" button copies in, so every screen has real data.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Agent, keysFromEnv, loadDotEnv, realModel } from '../src/agent'
import { writeSampleFiles } from './reset-sample.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
loadDotEnv(root)
const work = mkdtempSync(join(tmpdir(), 'amber-snapshot-'))
const projectDir = join(work, 'sample-project')
const dbPath = join(work, 'amber-jobs.db')
cpSync(join(root, 'sample-project'), projectDir, { recursive: true })
await writeSampleFiles(projectDir)
const log = (line: string): void => {
  if (!line.startsWith('answered by')) console.log(`  [agent] ${line}`)
}
const agent = new Agent({ dbPath, projectDir, model: realModel(keysFromEnv(), log), log })

/** Runs a job until it stops; approves emails and answers questions like a project manager. */
async function settle(jobId: string, approve = true): Promise<void> {
  for (let round = 0; round < 40; round++) {
    await agent.idle()
    const job = agent.getJob(jobId)!
    if (job.status === 'waiting_approval') {
      if (!approve) return
      for (const a of job.pending_approvals) agent.decide(a.id, true)
      continue
    }
    if (job.status === 'waiting_human') {
      if (job.options.mode === 'plan') agent.approvePlan(jobId)
      else agent.answer(jobId, 'Please finish the job now and list this question under needs_human in your report.')
      continue
    }
    if (job.status === 'running') continue
    return
  }
}
const run = async (goal: string, attach: string[] = [], approve = true): Promise<string> => {
  const t0 = Date.now()
  const id = agent.startJob(goal, attach.map((a) => join(projectDir, a))).id
  await settle(id, approve)
  const v = agent.getJob(id)!
  console.log(`=== ${v.status.padEnd(16)} ${Math.round((Date.now() - t0) / 1000)} s · ${v.actions.length} steps · ${goal.slice(0, 80)}`)
  return id
}

// Job 1 over five simulated days.
const job1 = await run('Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk.')
for (let day = 2; day <= 5; day++) {
  const r = agent.advanceDay()
  console.log(`  >>> day ${r.day} (${r.today}): ${r.events.length} event(s), woke ${r.woken.length}`)
  await settle(job1)
}
for (let day = 6; day <= 9 && agent.getJob(job1)!.status === 'waiting_event'; day++) {
  agent.advanceDay()
  await settle(job1)
}
console.log(`=== job 1 ended ${agent.getJob(job1)!.status}`)

// The other example jobs (after day 3, so the switchgear check sees the vendor's contradicting email).
await run("Check whether the switchgear submittal from the vendor meets our spec and tell me what's missing.")
await run("Here's a photo of today's delivery note. Check it against the PO and tell me what to do.", ['photos/DN-7781 delivery note PO-4506.png'])
await run('Which purchase orders will arrive after the schedule needs them, and what should we do about each?')
await run('Find everything we have on the generator GEN-01: purchase order, submittal, schedule activity and emails.')
await run('What must the chiller vendor submit under spec section 23 64 16? List each requirement with its clause.')
await run('How long do transformers usually take to arrive, and by when must TX-01 be delivered to keep the schedule?')
await run('Read the inbox and tell me what each vendor has said and what still needs an answer from us.')
// One job left waiting for a person, so the Approvals screen has something to decide.
await run('Email Brightline Cables about the shortage on delivery note DN-7781 (CT-02, 2 bends short on PO-4506) and ask when the missing items will arrive.', [], false)

const audit = agent.getAudit()
console.log(`\nJobs: ${agent.listJobs().map((j) => j.status).join(', ')}`)
console.log(`Audit events: ${audit.events.length}, chain intact: ${audit.verified.ok}; memory facts: ${agent.getMemory().length}; pending approvals: ${agent.pendingApprovals().length}`)
await agent.stop()
agent.close()

// Save it next to the code.
const out = join(root, 'demo-snapshot')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(projectDir, join(out, 'sample-project'), { recursive: true })
for (const name of ['amber-jobs.db', 'amber-jobs.db-wal', 'amber-jobs.db-shm']) if (existsSync(join(work, name))) cpSync(join(work, name), join(out, name))
console.log(`Saved the snapshot in ${out}`)
