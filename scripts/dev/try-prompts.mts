// Tries extra example prompts on a fresh copy of the sample project with the real model.
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Agent, keysFromEnv, loadDotEnv, realModel } from '../../src/agent'
import { writeSampleFiles } from '../reset-sample.mjs'

const root = resolve('.')
loadDotEnv(root)
const tmp = mkdtempSync(join(tmpdir(), 'amber-try-'))
cpSync(join(root, 'sample-project'), join(tmp, 'project'), { recursive: true })
await writeSampleFiles(join(tmp, 'project'))
const agent = new Agent({ dbPath: join(tmp, 'jobs.db'), projectDir: join(tmp, 'project'), model: realModel(keysFromEnv(), () => undefined), log: () => undefined })
const PROMPTS = process.argv.slice(2)
for (const goal of PROMPTS) {
  const t0 = Date.now()
  const job = agent.startJob(goal)
  for (let i = 0; i < 10; i++) {
    await agent.idle()
    const v = agent.getJob(job.id)!
    if (v.status === 'waiting_human') { agent.answer(job.id, 'Please finish now and list open questions under needs_human.'); continue }
    if (v.status === 'waiting_approval') { for (const a of v.pending_approvals) agent.decide(a.id, false); continue }
    break
  }
  const v = agent.getJob(job.id)!
  const r = v.report
  console.log(`\n=== ${goal}\nstatus ${v.status} · ${Math.round((Date.now() - t0) / 1000)} s · ${v.actions.length} steps · tools: ${[...new Set(v.actions.filter((a) => a.kind !== 'model').map((a) => a.name))].join(', ')}`)
  if (r) console.log(`summary: ${r.summary}\nfindings: ${r.findings.length} · at risk: ${r.at_risk_items.length} · conflicts: ${r.conflicts.length} · needs human: ${r.needs_human.length} · flags: ${r.flags.join('; ')}`)
}
agent.close()
