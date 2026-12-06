import type { AgentDb } from './db'
import type { Action, Job } from './types'

// The job's own record of where it stands, built from the saved plan and action log. It is given
// to the model whenever a job wakes up, so it never loses track of what it already did, even after
// a restart or when older tool results have been shortened.

const CHANGES = new Set(['send_email', 'place_order', 'update_submittal_log', 'save_draft_email', 'remember'])

function describe(a: Action): string {
  const input = (a.input ?? {}) as Record<string, unknown>
  const output = (a.output ?? {}) as Record<string, unknown>
  switch (a.name) {
    case 'send_email':
      return `emailed ${String(input.to)} ("${String(input.subject)}")`
    case 'place_order':
      return `ordered ${String(input.quantity)} x ${String(input.item_tag)} from ${String(input.vendor)}`
    case 'update_submittal_log':
      return `updated ${String(output.id)} in submittal_log.csv: ${JSON.stringify(output.new)} (${String(output.reason ?? '')})`
    case 'save_draft_email':
      return `saved a draft to ${String(input.to)}`
    case 'remember':
      return `remembered: ${String((output.saved as { fact?: string })?.fact ?? input.fact)}`
    default:
      return a.name
  }
}

export function jobRecap(db: AgentDb, job: Job): string {
  const lines = ['Where this job stands (your own saved record):']
  if (job.plan.length) lines.push(`Plan: ${job.plan.map((s) => `${s.id}. ${s.step} [${s.status}]`).join('; ')}`)
  const done = db.actionsFor(job.id).filter((a) => a.kind === 'tool' && a.status === 'done' && CHANGES.has(a.name) && !(a.output as { skipped?: string })?.skipped)
  if (done.length) lines.push('Done so far:', ...done.map((a) => `- ${a.day}: ${describe(a)}`))
  if (job.waiting?.reason) lines.push(`You were waiting for: ${job.waiting.reason} (until ${job.waiting.until ?? '?'}).`)
  return lines.join('\n')
}
