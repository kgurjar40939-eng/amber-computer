import type { JobView } from '../shared/jobs'

// A job as a readable Markdown report: the goal, the answer with its sources and confidence, items
// at risk, conflicts and questions for a human, the plan, approvals, memory and the full action log.

const STATUS: Record<JobView['status'], string> = {
  running: 'Working',
  waiting_approval: 'Needs your approval',
  waiting_event: 'Waiting',
  waiting_human: 'Question for you',
  done: 'Done',
  failed: 'Failed',
}

/** One table cell: no line breaks or pipes, and not too long. */
const cell = (value: unknown, max = 160): string => {
  const text = (typeof value === 'string' ? value : JSON.stringify(value ?? '')).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export function jobMarkdown(job: JobView, today: string): string {
  const r = job.report
  const out: string[] = []
  const add = (...lines: string[]): void => void out.push(...lines)
  const opts = job.options
  add(`# ${job.goal}`, '')
  add(
    `- **Job:** ${job.id} · ${STATUS[job.status]}`,
    `- **Started:** ${new Date(job.created_at).toISOString().slice(0, 16).replace('T', ' ')} · project day ${today}`,
    `- **Options:** ${opts.mode === 'plan' ? 'plan first' : 'run'} · ${opts.priority} priority${opts.deadline ? ` · due ${opts.deadline}` : ''} · ${opts.output} report${opts.approveRecordChanges ? ' · record changes need approval' : ''}`,
    `- **Exported by:** Amber Computer`,
    '',
  )

  add('## Answer', '', r ? r.summary : `Not finished yet (${STATUS[job.status]}).${job.waiting?.question ? ` Amber asks: ${job.waiting.question}` : ''}`, '')

  if (r && r.findings.length) {
    add('## Findings', '')
    r.findings.forEach((f, i) => {
      add(`${i + 1}. ${f.statement} _(confidence ${Math.round(f.confidence * 100)}%)_`)
      for (const s of f.sources) add(`   - Source: \`${s.file}\` · ${s.location}: "${s.quote.replace(/\s+/g, ' ')}"`)
    })
    add('')
  }
  if (r && r.at_risk_items.length) {
    add('## Items at risk', '', '| Item | Risk | Why | What to do |', '|---|---|---|---|')
    for (const a of r.at_risk_items) add(`| ${cell(a.item)} | ${cell(a.risk)} | ${cell(a.why, 300)} | ${cell(a.action ?? '', 300)} |`)
    add('')
  }
  const conflicts = r?.conflicts ?? job.conflicts
  if (conflicts.length || (r?.needs_human.length ?? 0) > 0) {
    add('## Conflicts and questions for a human', '')
    for (const c of conflicts) add(`- **Conflict about ${c.about}** (${c.between.join(' vs ')}): ${c.detail}`)
    for (const n of r?.needs_human ?? []) add(`- **${n.question}** ${n.why}`)
    add('')
  }
  if (r && r.flags.length) add('## Not found in the project data', '', ...r.flags.map((f) => `- ${f}`), '')

  if (job.plan.length) {
    add('## Plan', '')
    for (const s of job.plan) add(`- [${s.status === 'done' ? 'x' : ' '}] ${s.step} (${s.handler})${s.note ? `: ${s.note}` : ''}`)
    add('')
  }
  if (job.approvals.length) {
    add('## Approvals', '')
    for (const a of job.approvals) add(`- #${a.id} ${a.summary}: **${a.status}**`)
    add('')
  }
  const memory = [...job.memory_used.map((m) => `- Used #${m.id}: ${m.fact} (source: ${m.source})`), ...(r?.memory_added ?? []).map((m) => `- Added #${m.id}: ${m.fact} (source: ${m.source})`)]
  if (memory.length) add('## Memory', '', ...memory, '')

  add(`## Action log (${job.actions.length} steps)`, '', '| # | Day | Kind | Tool or specialist | Status | Source |', '|---|---|---|---|---|---|')
  for (const a of job.actions) {
    const src = a.sources[0] ? `${a.sources[0].file} · ${a.sources[0].location}${a.sources.length > 1 ? ` (+${a.sources.length - 1})` : ''}` : ''
    add(`| ${a.id} | ${a.day} | ${a.kind} | ${cell(a.name)} | ${a.status} | ${cell(src)} |`)
  }
  add('')
  if (r) add(`_Model: ${r.usage.model} · ${r.usage.calls} calls · ${r.usage.input_tokens.toLocaleString('en-US')} input and ${r.usage.output_tokens.toLocaleString('en-US')} output tokens · ${r.usage.seconds} s_`, '')
  return out.join('\n')
}
