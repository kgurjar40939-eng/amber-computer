import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Agent } from '../src/agent'
import type { ModelFn, ToolMessage } from '../src/agent/types'
import type { ToolChatResult } from '../src/main/ai/toolChat'
import { writeSampleFiles } from '../scripts/reset-sample.mjs'

// Phase 2: plan-only jobs, job options, request changes, the approvals list and the overview.

type Step = (messages: ToolMessage[]) => { calls?: [string, Record<string, unknown>][] }
let n = 0
function fakeModel(steps: Step[], seen?: { tools: string[][]; firstUser: string[] }): ModelFn {
  let i = 0
  return async (messages, tools): Promise<ToolChatResult> => {
    seen?.tools.push(tools.map((t) => t.name))
    const user = messages.find((m) => m.role === 'user')
    if (seen && user && 'content' in user) seen.firstUser.push(String(user.content))
    const step = steps[Math.min(i++, steps.length - 1)]!(messages)
    const calls = (step.calls ?? []).map(([name, args]) => ({ id: `p2-${++n}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }))
    return { message: { role: 'assistant', content: null, ...(calls.length ? { tool_calls: calls } : {}) }, provider: 'gemini', model: 'fake', usage: { inputTokens: 1, outputTokens: 1 }, seconds: 0 }
  }
}
const plan: Step = () => ({ calls: [['set_plan', { steps: [{ step: 'Update the log', handler: 'tool:update_submittal_log' }] }]] })
const finish: Step = () => ({ calls: [['finish', { summary: 'Done.', findings: [] }]] })
const update: Step = () => ({ calls: [['update_submittal_log', { id: 'S-005', status: 'Submitted', reason: 'test' }]] })
const email: Step = () => ({ calls: [['send_email', { to: 'projects@nimbus-chillers.example.com', subject: 'CH-01', body: 'Please send it.' }]] })

async function freshProject(): Promise<{ dir: string; db: string }> {
  const root = mkdtempSync(join(tmpdir(), 'amber-p2-'))
  cpSync('sample-project', join(root, 'project'), { recursive: true })
  await writeSampleFiles(join(root, 'project'))
  return { dir: join(root, 'project'), db: join(root, 'jobs.db') }
}

describe('phase 2: command center features', () => {
  it('plan-only jobs change nothing until a person approves the plan', async () => {
    const p = await freshProject()
    const seen = { tools: [] as string[][], firstUser: [] as string[] }
    const agent = new Agent({
      dbPath: p.db,
      projectDir: p.dir,
      model: fakeModel([plan, update, () => ({ calls: [['ask_human', { question: 'Approve this plan?', why: 'plan ready' }]] }), update, finish], seen),
    })
    const job = agent.startJob('Mark S-005 submitted', [], { mode: 'plan', priority: 'high', deadline: '2026-12-04', output: 'summary' })
    await agent.idle()
    let view = agent.getJob(job.id)!
    expect(view.options).toMatchObject({ mode: 'plan', priority: 'high', deadline: '2026-12-04', output: 'summary' })
    expect(seen.firstUser[0]).toContain('Plan only')
    expect(seen.tools[0]).not.toContain('update_submittal_log')
    expect(seen.tools[0]).not.toContain('send_email')
    expect(view.actions.find((a) => a.name === 'update_submittal_log')?.output).toMatchObject({ kind: 'permission' })
    expect(view.status).toBe('waiting_human')
    expect(agent.project.readCsv('submittal_log.csv').rows.find((r) => r.values.id === 'S-005')?.values.status).toBe('Not submitted')

    agent.approvePlan(job.id)
    await agent.idle()
    view = agent.getJob(job.id)!
    expect(view.options.mode).toBe('run')
    expect(view.status).toBe('done')
    expect(agent.project.readCsv('submittal_log.csv').rows.find((r) => r.values.id === 'S-005')?.values.status).toBe('Submitted')
    expect(agent.getAudit(job.id).events.map((e) => e.action)).toContain('plan.approved')
    agent.close()
  })

  it('"request changes" rejects that version and tells the agent what to change', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan, email, finish]) })
    const job = agent.startJob('Chase Nimbus')
    await agent.idle()
    const approvals = agent.pendingApprovals()
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({ job_id: job.id, tool: 'send_email' })
    agent.decide(approvals[0]!.id, false, 'Mention activity A-110 and ask for 10 December')
    await agent.idle()
    const reply = agent.db.getJob(job.id)!.messages.find((m) => m.role === 'tool' && m.content.includes('changes_requested'))
    expect(reply && 'content' in reply ? reply.content : '').toContain('Mention activity A-110')
    expect(agent.pendingApprovals()).toHaveLength(0)
    agent.close()
  })

  it('the overview counts come from the records, with their sources', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel([plan, email, finish]) })
    agent.startJob('Chase Nimbus')
    await agent.idle()
    const overview = agent.overview()
    const metric = (label: string) => overview.metrics.find((m) => m.label === label)!
    expect(metric('Approvals waiting for you').value).toBe(1)
    // S-002..S-006 have passed their required date on 2026-12-01 without being submitted (S-012 is "revise and resubmit").
    expect(metric('Overdue submittals').items.map((i) => i.split(' ')[0])).toEqual(['S-002', 'S-003', 'S-004', 'S-005', 'S-006', 'S-012'])
    expect(metric('Overdue submittals').source).toContain('submittal_log.csv')
    expect(metric('Deliveries later than the schedule allows').items.map((i) => i.split(':')[0])).toEqual(['CH-01', 'GEN-01'])
    expect(overview.recent[0]!.action).toBe('approval.requested')
    agent.close()
  })
})
