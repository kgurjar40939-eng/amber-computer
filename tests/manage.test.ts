import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Agent } from '../src/agent'
import type { ModelFn } from '../src/agent/types'
import type { ToolChatResult } from '../src/main/ai/toolChat'
import { writeSampleFiles } from '../scripts/reset-sample.mjs'

// Deleting and exporting jobs.

let n = 0
function fakeModel(calls: [string, Record<string, unknown>][][], gate?: Promise<void>): ModelFn {
  let i = 0
  return async (): Promise<ToolChatResult> => {
    if (gate) await gate
    const step = (calls[Math.min(i++, calls.length - 1)] ?? []).map(([name, args]) => ({ id: `m-${++n}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }))
    return { message: { role: 'assistant', content: null, tool_calls: step }, provider: 'gemini', model: 'fake', usage: { inputTokens: 1, outputTokens: 1 }, seconds: 0 }
  }
}

async function freshProject(): Promise<{ dir: string; db: string }> {
  const root = mkdtempSync(join(tmpdir(), 'amber-manage-'))
  cpSync('sample-project', join(root, 'project'), { recursive: true })
  await writeSampleFiles(join(root, 'project'))
  return { dir: join(root, 'project'), db: join(root, 'jobs.db') }
}

const finishWithFinding: [string, Record<string, unknown>][][] = [
  [['set_plan', { steps: [{ step: 'Read the log', handler: 'tool:query_csv' }] }]],
  [
    [
      'finish',
      {
        summary: 'S-002 is late.',
        findings: [{ statement: 'S-002 | chillers is not submitted', confidence: 0.9, sources: [{ file: 'submittal_log.csv', location: 'row 3', quote: 'S-002' }] }],
      },
    ],
  ],
]

describe('managing jobs', () => {
  it('exports a job as Markdown and JSON', async () => {
    const p = await freshProject()
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel(finishWithFinding) })
    const job = agent.startJob('Which submittals are late?')
    await agent.idle()
    const md = agent.exportJob(job.id, 'md')
    expect(md.fileName).toBe(`${job.id}.md`)
    expect(md.content).toContain('# Which submittals are late?')
    expect(md.content).toContain('## Action log')
    expect(md.content).toContain('## Plan')
    const json = JSON.parse(agent.exportJob(job.id, 'json').content)
    expect(json.id).toBe(job.id)
    expect(json.actions.length).toBeGreaterThan(0)
    expect(agent.getAudit(job.id).events.some((e) => e.action === 'job.exported')).toBe(true)
    agent.close()
  })

  it('deletes a job with its steps, keeps the audit chain intact, and refuses while it is working', async () => {
    const p = await freshProject()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const agent = new Agent({ dbPath: p.db, projectDir: p.dir, model: fakeModel(finishWithFinding, gate) })
    const job = agent.startJob('Which submittals are late?')
    expect(() => agent.deleteJob(job.id)).toThrow(/working on this job/)
    release()
    await agent.idle()
    expect(agent.deleteJob(job.id)).toEqual({ deleted: job.id })
    expect(agent.getJob(job.id)).toBeNull()
    expect(agent.listJobs()).toHaveLength(0)
    const audit = agent.getAudit()
    expect(audit.verified.ok).toBe(true)
    expect(audit.events.some((e) => e.action === 'job.deleted' && e.job_id === job.id)).toBe(true)
    expect(() => agent.deleteJob(job.id)).toThrow(/no job/)
    agent.close()
  })
})
