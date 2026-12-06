import { cpSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Agent } from '../src/agent'
import type { ToolContext } from '../src/agent/context'
import { readDocument } from '../src/agent/documents'
import { leadTime } from '../src/agent/specialists/leadTime'
import { scheduleRisk } from '../src/agent/specialists/scheduleRisk'
import type { ModelFn, ToolMessage } from '../src/agent/types'
import type { ToolChatResult } from '../src/main/ai/toolChat'
import { writeSampleFiles } from '../scripts/reset-sample.mjs'

// The agent core with a scripted fake model: no network, no Electron. Each test works on a fresh
// copy of the sample project in a temp folder.

type Step = (messages: ToolMessage[]) => { content?: string; calls?: [string, Record<string, unknown>][] }

let counter = 0
/** A model that plays back scripted replies, one per call (the last one repeats). */
function fakeModel(steps: Step[], onCall?: (n: number) => void): ModelFn & { calls: () => number } {
  let n = 0
  const fn = async (messages: ToolMessage[]): Promise<ToolChatResult> => {
    const step = steps[Math.min(n, steps.length - 1)]!(messages)
    n += 1
    onCall?.(n)
    const calls = (step.calls ?? []).map(([name, args]) => ({ id: `call-${++counter}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }))
    return { message: { role: 'assistant', content: step.content ?? null, ...(calls.length ? { tool_calls: calls } : {}) }, provider: 'gemini', model: 'fake-model', usage: { inputTokens: 100, outputTokens: 20 }, seconds: 0.1 }
  }
  return Object.assign(fn, { calls: () => n })
}

const plan: Step = () => ({ calls: [['set_plan', { steps: [{ step: 'Do the job', handler: 'tool' }] }]] })
const finish = (extra: Record<string, unknown> = {}): Step => () => ({ calls: [['finish', { summary: 'Done.', findings: [], ...extra }]] })
const NIMBUS = 'projects@nimbus-chillers.example.com'
const email = { to: NIMBUS, subject: 'CH-01 submittal is late', body: 'Please send the CH-01 submittal.' }

async function freshProject(): Promise<{ dir: string; db: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'amber-test-'))
  cpSync('sample-project', join(dir, 'project'), { recursive: true })
  await writeSampleFiles(join(dir, 'project'))
  return { dir: join(dir, 'project'), db: join(dir, 'jobs.db') }
}

const outbox = (dir: string): string[] => readdirSync(join(dir, 'outbox')).filter((f) => f.endsWith('.json'))

function ctxFor(agent: Agent): ToolContext {
  const job = agent.startJob('test context') // never runs far: the model below only plans
  return { job: agent.db.getJob(job.id)!, db: agent.db, project: agent.project, model: fakeModel([plan]), today: agent.today().today, log: () => undefined }
}

describe('agent core', () => {
  it('blocks send_email until a human approves it', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan, () => ({ calls: [['send_email', email]] }), finish()]) })
    const job = agent.startJob('Chase Nimbus')
    await agent.idle()
    let view = agent.getJob(job.id)!
    expect(view.status).toBe('waiting_approval')
    expect(view.pending_approvals).toHaveLength(1)
    expect(view.pending_approvals[0]!.summary).toContain(NIMBUS)
    expect(outbox(p.dir)).toHaveLength(0)

    agent.decide(view.pending_approvals[0]!.id, true)
    await agent.idle()
    view = agent.getJob(job.id)!
    expect(outbox(p.dir)).toHaveLength(1)
    expect(view.status).toBe('done')
    agent.close()
  })

  it('carries on after a restart in the middle of a job without repeating anything', async () => {
    const p = await freshProject()
    let first: Agent | null = null
    const steps: Step[] = [
      plan,
      () => ({ calls: [['update_submittal_log', { id: 'S-005', status: 'Submitted', reason: 'test' }], ['remember', { fact: 'Vantara submitted FIRE-01', source_file: 'submittal_log.csv', source_location: 'row 6' }]] }),
      finish(),
    ]
    // The "app" closes right after the model's second reply, before its tool calls run.
    const model1 = fakeModel(steps, (n) => {
      if (n === 2) first!.requestStop()
    })
    first = new Agent({ dbPath: p.db, projectDir: p.dir, model: model1 })
    const job = first.startJob('Update the log')
    await first.idle()
    expect(first.getJob(job.id)!.status).toBe('running')
    expect(first.getJob(job.id)!.actions.filter((a) => a.name === 'update_submittal_log')).toHaveLength(0)
    first.close()

    // Restart: a new agent on the same database continues with the saved tool calls, not a new model call.
    const model2 = fakeModel(steps.slice(2))
    const second = new Agent({ dbPath: p.db, projectDir: p.dir, model: model2 })
    expect(second.resume()).toEqual([job.id])
    await second.idle()
    const view = second.getJob(job.id)!
    expect(view.status).toBe('done')
    expect(view.actions.filter((a) => a.name === 'update_submittal_log')).toHaveLength(1)
    expect(second.getMemory()).toHaveLength(1)
    expect(model2.calls()).toBe(1) // only the finish step was asked for again
    second.close()
  })

  it('never sends the same email twice', async () => {
    const p = await freshProject()
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, () => ({ calls: [['send_email', email]] }), () => ({ calls: [['send_email', { ...email, subject: 'Reminder' }]] }), finish()]),
    })
    const job = agent.startJob('Chase Nimbus twice')
    await agent.idle()
    agent.decide(agent.getJob(job.id)!.pending_approvals[0]!.id, true)
    await agent.idle()
    const view = agent.getJob(job.id)!
    expect(view.status).toBe('done')
    expect(outbox(p.dir)).toHaveLength(1)
    expect(view.approvals).toHaveLength(1) // the second attempt was not even put to a human
    expect(view.actions.some((a) => (a.output as { skipped?: string })?.skipped === 'already done')).toBe(true)
    agent.close()
  })

  it('removes a finding whose quote is not in the cited file', async () => {
    const p = await freshProject()
    const real = 'S-002,CH-01,Air-cooled chillers (2 nos),23 64 16,Nimbus Chillers Ltd,2026-11-10,,Not submitted,2026-11-12'
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([
        plan,
        finish({
          findings: [
            { statement: 'CH-01 submittal is not submitted', confidence: 0.9, sources: [{ file: 'submittal_log.csv', location: 'row 3', quote: real }] },
            { statement: 'Nimbus promised the submittal next week', confidence: 0.9, sources: [{ file: 'inbox/2026-11-24_msg-001.json', location: 'message msg-001', quote: 'Nimbus promised the submittal next week' }] },
          ],
        }),
      ]),
    })
    const job = agent.startJob('Report on CH-01')
    await agent.idle()
    const report = agent.getJob(job.id)!.report!
    expect(report.findings.map((f) => f.statement)).toEqual(['CH-01 submittal is not submitted'])
    expect(report.needs_human.some((n) => n.question.includes('Nimbus promised'))).toBe(true)
    agent.close()
  })

  it('wakes a waiting job when advanceDay brings new mail, retrying a tool that fails once', async () => {
    const p = await freshProject()
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, () => ({ calls: [['wait_for', { until: '2026-12-05', reason: 'replies' }]] }), () => ({ calls: [['read_inbox', { since: '2026-12-02' }]] }), finish()]),
    })
    const job = agent.startJob('Wait for replies')
    await agent.idle()
    expect(agent.getJob(job.id)!.status).toBe('waiting_event')
    const day = agent.advanceDay()
    expect(day.today).toBe('2026-12-02')
    expect(day.woken).toEqual([job.id])
    await agent.idle()
    const view = agent.getJob(job.id)!
    expect(view.status).toBe('done')
    // Day 2's simulated mailbox outage: logged as a retry, then the second try worked.
    expect(view.actions.filter((a) => a.kind === 'retry' && a.name === 'read_inbox')).toHaveLength(1)
    expect(view.actions.find((a) => a.kind === 'tool' && a.name === 'read_inbox')?.status).toBe('done')
    agent.close()
  })

  it('lead_time returns a range with lower confidence for few orders', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan]) })
    const ctx = ctxFor(agent)
    const gen = leadTime({ item_type: 'generator', vendor: 'Halden' }, ctx)
    expect(gen.output.based_on_orders).toBe(4)
    expect(gen.output.range_days).toEqual({ earliest: 120, likely: 143, latest: 150 })
    expect(gen.confidence).toBe(0.85)
    const fire = leadTime({ item_type: 'fire suppression' }, ctx)
    expect(fire.output.based_on_orders).toBe(1)
    expect(fire.confidence).toBeLessThan(0.5)
    await agent.idle()
    agent.close()
  })

  it('schedule_risk links schedule rows named differently and rates float', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan]) })
    const result = scheduleRisk({ item_tags: ['CH-01', 'GEN-01', 'UPS-01', 'FIRE-01'] }, ctxFor(agent))
    const risk = Object.fromEntries((result.output.items as { item_tag: string; risk: string }[]).map((i) => [i.item_tag, i.risk]))
    expect(risk).toEqual({ 'CH-01': 'high', 'GEN-01': 'high', 'UPS-01': 'low', 'FIRE-01': 'low' })
    await agent.idle()
    agent.close()
  })

  it('puts a disagreement between sources in the report as a conflict for a human', async () => {
    const p = await freshProject()
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, () => ({ calls: [['call_specialist', { name: 'lead_time', input: { item_type: 'transformer', item_tag: 'TX-01' } }]] }), finish()]),
    })
    const job = agent.startJob('When will TX-01 arrive?')
    await agent.idle()
    const report = agent.getJob(job.id)!.report!
    expect(report.conflicts).toHaveLength(1)
    expect(report.conflicts[0]!.about).toBe('TX-01')
    expect(report.needs_human.some((n) => n.question.includes('TX-01'))).toBe(true)
    expect(report.specialists_used[0]!.name).toBe('lead_time')
    agent.close()
  })

  it('refuses a memory fact without a source', async () => {
    const p = await freshProject()
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, () => ({ calls: [['remember', { fact: 'Nimbus is always late' }]] }), finish()]),
    })
    const job = agent.startJob('Remember something')
    await agent.idle()
    expect(agent.getMemory()).toHaveLength(0)
    const error = agent.getJob(job.id)!.actions.find((a) => a.name === 'remember')
    expect(error?.kind).toBe('error')
    expect(JSON.stringify(error?.output)).toContain('needs a source')
    agent.close()
  })

  it('reads page locations from the PDF and section locations from the Word file', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan]) })
    const pdf = await readDocument(agent.project, 'specs/23 64 16 Chillers.pdf')
    expect(pdf.sections.map((s) => s.location)).toEqual(['p. 1', 'p. 2', 'p. 3'])
    expect(pdf.sections[1]!.text).toContain('2.1 PERFORMANCE')
    const word = await readDocument(agent.project, 'specs/26 24 13 Switchgear.docx')
    const ratings = word.sections.find((s) => s.location === 'section “2.1 RATINGS”')
    expect(ratings?.text).toContain('65 kA for 1 second')
    await agent.idle()
    agent.close()
  })
})
