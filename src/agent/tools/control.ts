import { isDate, str, type ToolContext, type ToolDef } from '../context'
import { learnReplyTimes } from '../memory'
import { specialistByName, SPECIALISTS } from '../specialists/registry'
import { buildReport } from '../truth'
import type { Conflict, PlanStep } from '../types'

// Control tools: they steer the job (plan, specialists, asking a human, waiting, finishing).

const setPlan: ToolDef = {
  name: 'set_plan',
  description: 'Sets the plan shown to the project manager: the steps you will take and who handles each (a tool like "tool:query_csv" or a specialist like "specialist:schedule_risk"). Call it first.',
  parameters: {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        items: { type: 'object', properties: { step: { type: 'string' }, handler: { type: 'string' } }, required: ['step', 'handler'] },
      },
    },
    required: ['steps'],
  },
  risk: 'control',
  run: async (args, ctx) => {
    const steps = Array.isArray(args.steps) ? (args.steps as { step?: string; handler?: string }[]) : []
    if (steps.length === 0) throw new Error('A plan needs at least one step')
    // Steps already done stay in the plan, so the project manager keeps the whole story.
    const kept = ctx.job.plan.filter((s) => s.status === 'done')
    const fresh = steps.map((s, i) => ({ step: String(s.step ?? ''), handler: String(s.handler ?? ''), status: (i === 0 ? 'doing' : 'pending') as PlanStep['status'] }))
    ctx.job.plan = [...kept, ...fresh].map((s, i) => ({ ...s, id: i + 1 }))
    return { output: { plan: ctx.job.plan } }
  },
}

const updatePlan: ToolDef = {
  name: 'update_plan',
  description: 'Updates one plan step (status pending, doing, done or skipped, with an optional note), or adds a step when things change (give step and handler without id).',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'number' },
      status: { type: 'string', enum: ['pending', 'doing', 'done', 'skipped'] },
      note: { type: 'string' },
      step: { type: 'string' },
      handler: { type: 'string' },
    },
  },
  risk: 'control',
  run: async (args, ctx) => {
    const status = (['pending', 'doing', 'done', 'skipped'].includes(String(args.status)) ? args.status : 'pending') as PlanStep['status']
    const id = Number(args.id)
    const existing = ctx.job.plan.find((s) => s.id === id)
    if (existing) {
      existing.status = status
      if (typeof args.note === 'string') existing.note = args.note
      if (typeof args.step === 'string' && args.step) existing.step = args.step
    } else if (typeof args.step === 'string' && args.step) {
      ctx.job.plan.push({ id: ctx.job.plan.length + 1, step: args.step, handler: str(args, 'handler', true) || 'tool', status, note: typeof args.note === 'string' ? args.note : undefined })
    } else {
      throw new Error(`There is no plan step ${String(args.id)}; give an existing id, or step and handler to add one`)
    }
    return { output: { plan: ctx.job.plan } }
  },
}

/** Code-level check: two specialists that disagree about the same item. */
function crossCheck(ctx: ToolContext, name: string, output: Record<string, unknown>): Conflict[] {
  const conflicts: Conflict[] = []
  const earlier = ctx.db.actionsFor(ctx.job.id).filter((a) => a.kind === 'specialist' && a.status === 'done')
  const lead = (o: Record<string, unknown>) => o as { item_tag?: string | null; range_dates?: { earliest: string; likely: string; latest: string } | null }
  const sched = (o: Record<string, unknown>) => ((o as { items?: { item_tag: string; needed_by: string | null; days_late: number | null; risk: string }[] }).items ?? [])
  const pairs: { lead: ReturnType<typeof lead>; items: ReturnType<typeof sched> }[] = []
  if (name === 'lead_time') for (const a of earlier.filter((a) => a.name === 'schedule_risk')) pairs.push({ lead: lead(output), items: sched(a.output as Record<string, unknown>) })
  if (name === 'schedule_risk') for (const a of earlier.filter((a) => a.name === 'lead_time')) pairs.push({ lead: lead(a.output as Record<string, unknown>), items: sched(output) })
  for (const { lead: l, items } of pairs) {
    const item = items.find((i) => i.item_tag === l.item_tag?.toUpperCase())
    if (!item || !l.range_dates || !item.needed_by || item.days_late === null) continue
    // schedule_risk trusts the PO promise; lead_time trusts history. If they point opposite ways, a human decides.
    if (item.days_late <= 0 && l.range_dates.likely > item.needed_by) {
      conflicts.push({
        about: item.item_tag,
        between: ['schedule_risk', 'lead_time'],
        detail: `schedule_risk rates ${item.item_tag} ${item.risk} because the PO promise is on time, but lead_time history says it most likely arrives ${l.range_dates.likely} (range ${l.range_dates.earliest} to ${l.range_dates.latest}), after it is needed on ${item.needed_by}.`,
      })
    }
  }
  return conflicts
}

const callSpecialist: ToolDef = {
  name: 'call_specialist',
  description: `Calls a specialist for a step that needs one. Give it every relevant source you found. Specialists: ${SPECIALISTS.map(
    (s) => `${s.name} (${s.kind}): ${s.purpose} Input {${Object.keys((s.input_schema.properties ?? {}) as object).join(', ')}}`,
  ).join(' | ')}`,
  parameters: {
    type: 'object',
    properties: { name: { type: 'string', enum: SPECIALISTS.map((s) => s.name) }, input: { type: 'object', description: 'The specialist input, as described for it' } },
    required: ['name', 'input'],
  },
  risk: 'control',
  run: async (args, ctx) => {
    const name = str(args, 'name')
    const specialist = specialistByName(name)
    if (!specialist) throw new Error(`No specialist called ${name}. Choose one of: ${SPECIALISTS.map((s) => s.name).join(', ')}`)
    const input = typeof args.input === 'object' && args.input !== null ? (args.input as Record<string, unknown>) : {}
    const result = await specialist.run(input, ctx)
    const conflicts = [...(result.conflicts ?? []), ...crossCheck(ctx, name, result.output)]
    return {
      output: { ...result.output, confidence: result.confidence, checked_how: result.checked_how, ...(conflicts.length ? { conflicts_recorded: conflicts, note: 'These conflicts were recorded for a human. Do not pick a side; report them.' } : {}) },
      sources: result.sources,
      conflicts,
      usage: result.usage,
      specialist: { name, checked_how: result.checked_how, confidence: result.confidence },
    }
  },
}

const askHuman: ToolDef = {
  name: 'ask_human',
  description: 'Asks the project manager a question and pauses the job until they answer. Use it only when you cannot go on without the answer; otherwise list open questions in finish.needs_human.',
  parameters: { type: 'object', properties: { question: { type: 'string' }, why: { type: 'string' } }, required: ['question', 'why'] },
  risk: 'control',
  run: async (args, ctx) => {
    ctx.job.status = 'waiting_human'
    ctx.job.waiting = { question: str(args, 'question'), why: str(args, 'why') }
    return { output: { waiting_for_human: true }, pending: true }
  },
}

const waitFor: ToolDef = {
  name: 'wait_for',
  description:
    'Pauses the job until a new inbox message arrives or the given date is reached (simulated days). Use it after chasing someone instead of chasing again. You will be woken with what changed.',
  parameters: { type: 'object', properties: { until: { type: 'string', description: 'Latest date to wait to, YYYY-MM-DD' }, reason: { type: 'string' } }, required: ['until', 'reason'] },
  risk: 'control',
  run: async (args, ctx) => {
    const until = str(args, 'until')
    if (!isDate(until)) throw new Error('until must be YYYY-MM-DD')
    if (until <= ctx.today) throw new Error(`until must be after today (${ctx.today})`)
    ctx.job.status = 'waiting_event'
    ctx.job.waiting = { until, new_messages: true, since_date: ctx.today, reason: str(args, 'reason') }
    return { output: { waiting: true, until, reason: str(args, 'reason'), note: 'You will be woken when a new inbox message arrives or on that date.' } }
  },
}

const finish: ToolDef = {
  name: 'finish',
  description:
    'Ends the job with the final report. Every finding needs sources [{file, location, quote}] where the quote is copied exactly from that file (for memory: file "memory", location "fact #id"; for a photo: the photo file and its read_photo action). Code checks every quote; unverifiable findings go to needs_human.',
  parameters: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            statement: { type: 'string' },
            confidence: { type: 'number' },
            sources: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, location: { type: 'string' }, quote: { type: 'string' } }, required: ['file', 'location', 'quote'] } },
          },
          required: ['statement', 'confidence', 'sources'],
        },
      },
      at_risk_items: {
        type: 'array',
        items: { type: 'object', properties: { item: { type: 'string' }, risk: { type: 'string' }, why: { type: 'string' }, action: { type: 'string', description: 'What to do about it' } }, required: ['item', 'risk', 'why'] },
      },
      needs_human: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, why: { type: 'string' } }, required: ['question', 'why'] } },
      conflicts: { type: 'array', items: { type: 'object', properties: { about: { type: 'string' }, between: { type: 'array', items: { type: 'string' } }, detail: { type: 'string' } }, required: ['about', 'detail'] } },
    },
    required: ['summary', 'findings'],
  },
  risk: 'control',
  run: async (args, ctx) => {
    learnReplyTimes(ctx.db, ctx.project, ctx.job.id, ctx.today)
    const report = await buildReport(ctx, args)
    ctx.job.report = report
    ctx.job.status = 'done'
    ctx.job.waiting = null
    for (const step of ctx.job.plan) if (step.status === 'doing') step.status = 'done'
    return { output: { finished: true, findings_kept: report.findings.length, needs_human: report.needs_human.length, flags: report.flags } }
  },
}

export const CONTROL_TOOLS: ToolDef[] = [setPlan, updatePlan, callSpecialist, askHuman, waitFor, finish]
