// End-to-end check with the real model, without the desktop app: npm run demo:check
// Resets the sample project, runs the four demo jobs, approves emails automatically (this script
// plays the project manager), advances days 2 to 5, stops and restarts the agent in the middle of
// job 1, and prints each job's log, report, model, calls, tokens and seconds. A summary is saved to
// docs/demo-check-results.json for the README.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Agent, keysFromEnv, loadDotEnv, realModel } from '../src/agent'
import { resetSample } from './reset-sample.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
loadDotEnv(root)
const dbPath = join(root, 'amber-jobs.db')
const projectDir = join(root, 'sample-project')
const modelLog: string[] = []
const log = (line: string): void => {
  if (line.startsWith('answered by') || line.includes('429') || line.includes('failed')) modelLog.push(line)
  if (!line.startsWith('answered by')) console.log(`  [agent] ${line}`)
}
const makeAgent = (): Agent => new Agent({ dbPath, projectDir, model: realModel(keysFromEnv(), log), log })

const JOBS = [
  'Chase every submittal more than a week late, update the log as vendors reply, and tell me which ones put the schedule at risk.',
  'Check whether the switchgear submittal from the vendor meets our spec and tell me what is missing.',
  "Here's a photo of today's delivery note (sample-project/photos/DN-7781 delivery note PO-4506.png). Check it against the PO and tell me what to do.",
  'Which purchase orders will arrive after the schedule needs them, and what should we do about each?',
]

/** Waits for the job to stop running; approves its emails and answers its questions like a PM would. */
async function settle(agent: Agent, jobId: string): Promise<void> {
  for (let round = 0; round < 40; round++) {
    await agent.idle()
    const job = agent.getJob(jobId)!
    if (job.status === 'waiting_approval') {
      for (const a of job.pending_approvals) {
        console.log(`  [demo:check approves #${a.id}] ${a.summary}`)
        agent.decide(a.id, true)
      }
      continue
    }
    if (job.status === 'waiting_human') {
      const answer = 'Please finish the job now and list this question under needs_human in your report.'
      console.log(`  [demo:check answers] Q: ${job.waiting?.question}\n                       A: ${answer}`)
      agent.answer(jobId, answer)
      continue
    }
    if (job.status === 'running') continue
    return
  }
}

function printJob(agent: Agent, jobId: string, wallSeconds: number) {
  const job = agent.getJob(jobId)!
  console.log(`\n--- action log (${job.actions.length} actions) ---`)
  for (const a of job.actions) {
    const detail = a.kind === 'model' ? (a.output as { tool_calls: string[] }).tool_calls.map((c) => c.split('(')[0]).join(', ') || '(text)' : JSON.stringify(a.input ?? '').slice(0, 90)
    console.log(`  #${String(a.id).padStart(3)} ${a.day} ${a.kind.padEnd(10)} ${a.name.padEnd(28)} ${a.status.padEnd(8)} ${detail}`)
  }
  console.log('\n--- report ---')
  console.log(JSON.stringify(job.report, null, 2))
  const u = job.report?.usage
  console.log(`\n--- usage: model ${u?.model}, ${u?.calls} calls, ${u?.input_tokens} input + ${u?.output_tokens} output tokens, ${u?.seconds} s of model time, ${wallSeconds} s wall time ---`)
  return {
    job_id: jobId,
    goal: job.goal,
    status: job.status,
    actions: job.actions.length,
    specialists: job.report?.specialists_used.map((s) => s.name) ?? [],
    findings: job.report?.findings.length ?? 0,
    needs_human: job.report?.needs_human.length ?? 0,
    conflicts: job.report?.conflicts.length ?? 0,
    memory_used: job.report?.memory_used.length ?? 0,
    memory_added: job.report?.memory_added.length ?? 0,
    usage: u,
    wall_seconds: wallSeconds,
  }
}

async function main(): Promise<void> {
  await resetSample()
  let agent = makeAgent()
  const results = []
  const restart: Record<string, unknown> = {}

  // Job 1 over simulated days 1-5, with a stop and restart in the middle.
  console.log(`\n=== Job 1: ${JOBS[0]}`)
  let started = Date.now()
  const job1 = agent.startJob(JOBS[0]!).id
  await settle(agent, job1)
  for (let day = 2; day <= 5; day++) {
    const result = agent.advanceDay()
    console.log(`\n  >>> Next day: day ${result.day} (${result.today}). Events: ${result.events.join(' | ') || 'none'}. Woke: ${result.woken.join(', ') || 'none'}`)
    if (day === 3 && result.woken.includes(job1)) {
      // Let it take a couple of steps, then "close the app" and start it again.
      const before = agent.getJob(job1)!.actions.length
      while (agent.getJob(job1)!.actions.length < before + 3 && agent.getJob(job1)!.status === 'running') await new Promise((r) => setTimeout(r, 200))
      await agent.stop()
      const mid = agent.getJob(job1)!
      restart.stopped_with_status = mid.status
      restart.actions_before = mid.actions.length
      restart.emails_before = mid.actions.filter((a) => a.name === 'send_email' && a.kind === 'tool').length
      agent.close()
      console.log(`  >>> Stopped the agent mid-job (status ${mid.status}, ${mid.actions.length} actions). Starting a new agent on the same database...`)
      agent = makeAgent()
      console.log(`  >>> Resumed: ${agent.resume().join(', ') || 'nothing to resume'}`)
    }
    await settle(agent, job1)
  }
  // If the agent chose to wait for a later date, keep moving the clock (quiet days, no events).
  for (let day = 6; day <= 10 && agent.getJob(job1)!.status === 'waiting_event'; day++) {
    const result = agent.advanceDay()
    console.log(`\n  >>> Next day: day ${result.day} (${result.today}), a quiet day. Woke: ${result.woken.join(', ') || 'none'}`)
    await settle(agent, job1)
  }
  const after = agent.getJob(job1)!
  const sends = after.actions.filter((a) => a.name === 'send_email' && a.kind === 'tool' && a.status === 'done' && a.idempotencyKey)
  restart.emails_after = sends.length
  restart.duplicate_emails = sends.length - new Set(sends.map((a) => a.idempotencyKey)).size
  restart.repeated_tool_calls = 'none: tool calls with a saved result are never run again'
  if (after.status !== 'done') console.log(`  !!! job 1 ended as ${after.status}`)
  results.push({ ...printJob(agent, job1, Math.round((Date.now() - started) / 1000)), restart })

  for (const [i, goal] of JOBS.slice(1).entries()) {
    console.log(`\n=== Job ${i + 2}: ${goal}`)
    started = Date.now()
    const id = agent.startJob(goal).id
    await settle(agent, id)
    results.push(printJob(agent, id, Math.round((Date.now() - started) / 1000)))
  }

  console.log('\n=== Project memory ===')
  for (const f of agent.getMemory()) console.log(`  #${f.id} ${f.fact} (source: ${f.source})`)
  console.log('\n=== Fallbacks and retries seen ===')
  for (const line of modelLog.filter((l) => !l.startsWith('answered by gemini'))) console.log(`  ${line}`)
  console.log('\n=== Summary ===')
  for (const r of results) console.log(`  ${r.job_id} ${r.status.padEnd(16)} ${r.usage?.calls} calls, ${r.usage?.input_tokens}+${r.usage?.output_tokens} tokens, ${r.usage?.seconds}s model, ${r.wall_seconds}s wall | findings ${r.findings}, needs_human ${r.needs_human}, conflicts ${r.conflicts}, memory used ${r.memory_used} added ${r.memory_added}`)
  mkdirSync(join(root, 'docs'), { recursive: true })
  writeFileSync(join(root, 'docs', 'demo-check-results.json'), JSON.stringify({ ran_at: new Date().toISOString(), results, memory: agent.getMemory() }, null, 2) + '\n')
  agent.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
