import { cpSync, existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { Agent } from '../src/agent'
import { verifyAudit } from '../src/agent/audit'
import { AgentDb, SCHEMA_VERSION } from '../src/agent/db'
import { validate } from '../src/agent/schema'
import type { ModelFn, ToolMessage } from '../src/agent/types'
import type { ToolChatResult } from '../src/main/ai/toolChat'
import { writeSampleFiles } from '../scripts/reset-sample.mjs'

// Phase 1: migrations with backup, task leases, the policy layer, argument checks, the audit log.

type Step = (messages: ToolMessage[]) => { calls?: [string, Record<string, unknown>][] }
let n = 0
function fakeModel(steps: Step[], seen?: { tools: string[][] }): ModelFn & { calls: () => number } {
  let i = 0
  const fn = async (_messages: ToolMessage[], tools: { name: string }[]): Promise<ToolChatResult> => {
    seen?.tools.push(tools.map((t) => t.name))
    const step = steps[Math.min(i++, steps.length - 1)]!(_messages)
    const calls = (step.calls ?? []).map(([name, args]) => ({ id: `p1-${++n}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }))
    return { message: { role: 'assistant', content: null, ...(calls.length ? { tool_calls: calls } : {}) }, provider: 'gemini', model: 'fake', usage: { inputTokens: 1, outputTokens: 1 }, seconds: 0 }
  }
  return Object.assign(fn, { calls: () => i })
}
const plan: Step = () => ({ calls: [['set_plan', { steps: [{ step: 'Do it', handler: 'tool' }] }]] })
const finish: Step = () => ({ calls: [['finish', { summary: 'Done.', findings: [] }]] })

async function freshProject(): Promise<{ root: string; dir: string; db: string }> {
  const root = mkdtempSync(join(tmpdir(), 'amber-p1-'))
  cpSync('sample-project', join(root, 'project'), { recursive: true })
  await writeSampleFiles(join(root, 'project'))
  return { root, dir: join(root, 'project'), db: join(root, 'jobs.db') }
}

describe('phase 1: core architecture', () => {
  it('upgrades a database made before versioning, keeping its data and a backup', async () => {
    const p = await freshProject()
    // The first schema, as the hackathon version created it (no version table).
    const old = new DatabaseSync(p.db)
    old.exec(`CREATE TABLE jobs (id TEXT PRIMARY KEY, goal TEXT NOT NULL, status TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '[]', messages TEXT NOT NULL DEFAULT '[]', report TEXT, conflicts TEXT NOT NULL DEFAULT '[]', waiting TEXT, memory_used TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
    old.prepare("INSERT INTO jobs (id, goal, status, created_at, updated_at) VALUES ('job-old', 'Old job', 'done', 1, 1)").run()
    old.close()
    const db = new AgentDb(p.db)
    expect(db.schemaVersion()).toBe(SCHEMA_VERSION)
    expect(db.getJob('job-old')?.goal).toBe('Old job')
    expect(existsSync(`${p.db}.before-v${SCHEMA_VERSION}.bak`)).toBe(true)
    expect(db.leaseOf('job-old')).toEqual({ owner: null, until: null })
    db.close()
  })

  it('does not run a job another process is running (task lease), and runs it once the lease is free', async () => {
    const p = await freshProject()
    const first = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan]) })
    first.requestStop() // created but not run here
    const job = first.startJob('Leased job')
    await first.idle()
    first.close()
    // Another (live) process holds the lease.
    const other = new AgentDb(p.db)
    expect(other.acquireLease(job.id, 'other-process', 60_000)).toBe(true)
    const model = fakeModel([plan, finish])
    const second = new Agent({ dbPath: p.db, projectDir: p.dir, model })
    second.resume()
    await second.idle()
    expect(model.calls()).toBe(0)
    other.releaseLease(job.id, 'other-process')
    other.close()
    await second.kick(job.id)
    await second.idle()
    expect(second.getJob(job.id)!.status).toBe('done')
    expect(second.db.leaseOf(job.id).owner).toBeNull()
    second.requestStop()
    second.close()
  })

  it('applies the policy: refused tools are hidden and blocked, and stricter approval rules work', async () => {
    const p = await freshProject()
    const seen = { tools: [] as string[][] }
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      policy: { approvalFor: ['irreversible', 'reversible'], denied: ['place_order'] },
      model: fakeModel(
        [
          plan,
          () => ({ calls: [['place_order', { item_tag: 'CT-02', vendor: 'Brightline Cables', quantity: 2, reason: 'short' }]] }),
          () => ({ calls: [['update_submittal_log', { id: 'S-005', status: 'Submitted', reason: 'test' }]] }),
          finish,
        ],
        seen,
      ),
    })
    const job = agent.startJob('Policy test')
    await agent.idle()
    expect(seen.tools[0]).not.toContain('place_order')
    let view = agent.getJob(job.id)!
    expect(view.actions.find((a) => a.name === 'place_order')?.output).toMatchObject({ kind: 'permission' })
    // A reversible tool now waits for a human too.
    expect(view.status).toBe('waiting_approval')
    expect(view.pending_approvals[0]!.tool).toBe('update_submittal_log')
    agent.decide(view.pending_approvals[0]!.id, true)
    await agent.idle()
    view = agent.getJob(job.id)!
    expect(view.status).toBe('done')
    expect(agent.getAudit(job.id).events.map((e) => e.action)).toEqual(expect.arrayContaining(['tool.denied', 'approval.requested', 'approval.decided', 'approved.action']))
    agent.close()
  })

  it('checks tool arguments against the schema before the tool runs', async () => {
    expect(validate({ id: 'S-1' }, { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] })).toEqual(['arguments.reason is required'])
    expect(validate({ id: '3', status: 'later' }, { type: 'object', properties: { id: { type: 'number' }, status: { type: 'string', enum: ['done', 'doing'] } } })).toEqual(['arguments.status must be one of: done, doing'])
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan, () => ({ calls: [['update_submittal_log', { id: 'S-005', status: 'Submitted' }]] }), finish]) })
    const job = agent.startJob('Missing reason')
    await agent.idle()
    const action = agent.getJob(job.id)!.actions.find((a) => a.name === 'update_submittal_log')
    expect(action?.kind).toBe('error')
    expect(action?.output).toMatchObject({ kind: 'validation', error: expect.stringContaining('reason is required') })
    agent.close()
  })

  it('keeps a tamper-evident audit log of governance events', async () => {
    const p = await freshProject()
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, () => ({ calls: [['send_email', { to: 'projects@nimbus-chillers.example.com', subject: 'CH-01', body: 'Please send it.' }]] }), finish]),
    })
    const job = agent.startJob('Chase Nimbus')
    await agent.idle()
    agent.decide(agent.getJob(job.id)!.pending_approvals[0]!.id, true)
    await agent.idle()
    agent.advanceDay()
    await agent.idle()
    const log = agent.getAudit()
    expect(log.verified).toEqual({ ok: true, checked: log.events.length, brokenAt: null })
    expect(log.events.map((e) => e.action)).toEqual(['job.started', 'approval.requested', 'approval.decided', 'external.action', 'job.finished', 'day.advanced'])
    // Changing an old row breaks the chain at that row.
    const target = log.events[2]!.id
    agent.db.db.prepare("UPDATE audit_events SET outcome = 'rejected' WHERE id = ?").run(target)
    expect(verifyAudit(agent.db)).toMatchObject({ ok: false, brokenAt: target })
    agent.close()
  })
})
