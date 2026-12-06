import type { ToolContext } from './context'
import { documentText } from './documents'
import { containsQuote, nearlyContainsQuote } from './text'
import type { Action, Conflict, Finding, NeedsHuman, Report, Source } from './types'

// Truth checks, in code (not in the prompt). Before a report is saved:
// 1. every finding's sources are checked: the quote must really be in that file's extracted text
//    (a photo finding must point to the photo and a read_photo action that saw the quote; a memory
//    finding to a fact that says it). A finding with no checkable source is removed and handed to
//    a human;
// 2. every item tag, PO number, company name and email address in the report must exist in the
//    project data, or it is flagged;
// 3. confidence starts from the model's value and drops for failed checks; below 0.7 a human is asked.

const ANY_TAG = /\b[A-Z]{2,5}-\d{2}\b(?![-\d])/g
const PO = /\bPO-\d{3,6}\b/g
const COMPANY = /\b((?:[A-Z][A-Za-z&]+\s+){1,3}(?:Pvt\.?\s+Ltd|Ltd|Limited|Inc|LLC|Corp|Corporation|GmbH))\b/g
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const IMAGE = /\.(png|jpe?g|webp)$/i

const cleanPath = (file: string): string => file.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^sample-project\//, '')

/** Every string and number in a value, joined (to search a read_photo result for a quote). */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).map(flatten).join(' ')
  return String(value)
}

/** exact: the quote is in the file word for word · close: near-verbatim (a word or two missing) · failed: not there. */
export interface SourceCheck {
  status: 'exact' | 'close' | 'failed'
  problem?: string
}

const compare = (text: string, quote: string, where: string): SourceCheck =>
  containsQuote(text, quote) ? { status: 'exact' } : nearlyContainsQuote(text, quote) ? { status: 'close' } : { status: 'failed', problem: `quote not found in ${where}` }

/** Is this source real? */
export async function checkSource(ctx: ToolContext, source: Source, actions: Action[]): Promise<SourceCheck> {
  const file = cleanPath(source.file ?? '')
  const quote = source.quote ?? ''
  const fail = (problem: string): SourceCheck => ({ status: 'failed', problem })
  if (!file) return fail('no file given')
  if (file === 'memory') {
    const id = Number(/#?(\d+)/.exec(source.location ?? '')?.[1])
    const fact = ctx.db.getMemory(id)
    if (!fact) return fail(`memory fact ${source.location} does not exist`)
    return compare(fact.fact, quote, `memory fact #${id}`)
  }
  if (!ctx.project.exists(file)) return fail(`${file} does not exist`)
  if (IMAGE.test(file)) {
    const reads = actions.filter((a) => a.name === 'read_photo' && a.status === 'done' && cleanPath(String((a.input as { path?: string }).path ?? '')) === file)
    if (reads.length === 0) return fail(`no read_photo action read ${file}`)
    const named = Number(/#(\d+)/.exec(source.location ?? '')?.[1])
    const candidates = Number.isFinite(named) ? reads.filter((a) => a.id === named) : reads
    if (candidates.length === 0) return fail(`action #${named} did not read ${file}`)
    const checks = candidates.map((a) => compare(flatten(a.output), quote, 'what read_photo saw'))
    return checks.find((c) => c.status === 'exact') ?? checks.find((c) => c.status === 'close') ?? checks[0]!
  }
  try {
    return compare(await documentText(ctx.project, file), quote, file)
  } catch (error) {
    return fail(`${file} could not be read (${error instanceof Error ? error.message : String(error)})`)
  }
}

/** Tags, PO numbers, companies and emails that exist in the project data. */
async function knownNames(ctx: ToolContext) {
  const texts: string[] = []
  for (const f of ctx.project.listFiles()) {
    if (IMAGE.test(f.path) || f.path === 'clock.json') continue
    try {
      texts.push(await documentText(ctx.project, f.path))
    } catch {
      // unreadable files add nothing
    }
  }
  const all = texts.join('\n')
  return {
    tags: new Set(all.match(ANY_TAG) ?? []),
    pos: new Set(all.match(PO) ?? []),
    vendors: ctx.project.readCsv('vendors.csv').rows.map((r) => (r.values.vendor ?? '').toLowerCase()),
    emails: new Set((all.match(EMAIL) ?? []).map((e) => e.toLowerCase())),
  }
}

/** Names in `text` that are not in the project data. */
function unknownNames(text: string, known: Awaited<ReturnType<typeof knownNames>>): string[] {
  const out = new Set<string>()
  for (const t of text.match(ANY_TAG) ?? []) if (!known.tags.has(t)) out.add(`item tag ${t}`)
  for (const p of text.match(PO) ?? []) if (!known.pos.has(p)) out.add(`PO number ${p}`)
  for (const e of text.match(EMAIL) ?? []) if (!known.emails.has(e.toLowerCase())) out.add(`email address ${e}`)
  for (const m of text.matchAll(COMPANY)) {
    const name = m[1]!.toLowerCase()
    const first = name.split(/\s+/).slice(0, 2).join(' ')
    if (!known.vendors.some((v) => v === name || v.startsWith(first))) out.add(`company ${m[1]}`)
  }
  return [...out]
}

const round = (n: number): number => Math.round(Math.max(0, Math.min(1, n)) * 100) / 100

/** Two conflicts are the same when they name the same item tag or spec clause (e.g. CH-01, 2.2.C). */
function sameSubject(a: Conflict, b: Conflict): boolean {
  const keys = (c: Conflict) => new Set([...`${c.about} ${c.detail}`.matchAll(/\b[A-Z]{2,5}-\d{2}\b|\b\d\.\d\.[A-Z]\b/g)].map((m) => m[0]))
  const ka = keys(a)
  return a.detail === b.detail || [...keys(b)].some((k) => ka.has(k))
}

/** Attachments named by the cited emails that are not in the project. */
function missingAttachments(ctx: ToolContext, sources: Source[]): { message: string; path: string }[] {
  const out: { message: string; path: string }[] = []
  const cited = new Set(sources.map((s) => s.file).filter((f) => /^inbox\/.+\.json$/.test(f)))
  for (const m of ctx.project.messages('inbox')) {
    if (!cited.has(m.file)) continue
    for (const path of m.attachments) if (!ctx.project.exists(path)) out.push({ message: m.file, path })
  }
  return out
}

/** Builds the final report from the model's finish() arguments, after the truth checks. */
export async function buildReport(ctx: ToolContext, args: Record<string, unknown>): Promise<Report> {
  const { job, db } = ctx
  const actions = db.actionsFor(job.id)
  const known = await knownNames(ctx)
  const needsHuman: NeedsHuman[] = Array.isArray(args.needs_human) ? (args.needs_human as NeedsHuman[]).filter((n) => n && n.question) : []
  const findings: Finding[] = []

  for (const raw of Array.isArray(args.findings) ? (args.findings as Partial<Finding>[]) : []) {
    const statement = String(raw.statement ?? '').trim()
    if (!statement) continue
    let confidence = typeof raw.confidence === 'number' ? raw.confidence : 0.7
    const kept: Source[] = []
    const failed: string[] = []
    let close = 0
    for (const source of Array.isArray(raw.sources) ? raw.sources : []) {
      const check = await checkSource(ctx, source, actions)
      if (check.status === 'failed') failed.push(check.problem ?? 'not found')
      else kept.push({ ...source, file: cleanPath(source.file) })
      if (check.status === 'close') close += 1
    }
    // A quote that is only nearly verbatim costs a little confidence.
    confidence -= 0.05 * close
    if (kept.length === 0) {
      needsHuman.push({ question: `Please verify: ${statement}`, why: `Removed from the findings: no source could be checked (${failed.join('; ') || 'no sources given'}).` })
      continue
    }
    confidence -= 0.2 * failed.length
    const unknown = unknownNames(statement, known)
    if (unknown.length) confidence -= 0.3
    // A message that says something is attached is not proof it arrived (unless the finding says so).
    const saysMissing = /missing|not (been )?received|not in the project|not attached/i.test(statement)
    for (const missing of saysMissing ? [] : missingAttachments(ctx, kept)) {
      confidence -= 0.3
      needsHuman.push({ question: `Check before relying on: ${statement}`, why: `${missing.message} says it attaches ${missing.path}, but that file is not in the project.` })
    }
    confidence = round(confidence)
    // One question per finding is enough.
    if (confidence < 0.7 && !needsHuman.some((n) => n.question.includes(statement))) needsHuman.push({ question: `Please confirm: ${statement}`, why: `Confidence ${confidence} is below 0.7${failed.length ? ` (${failed.length} source(s) failed the check)` : ''}${unknown.length ? `; mentions ${unknown.join(', ')}` : ''}.` })
    findings.push({ statement, sources: kept, confidence })
  }

  // Conflicts found in code by specialists, plus any the model reported that code did not already
  // record (same item tag or clause = same conflict). A human decides each one.
  const conflicts: Conflict[] = [...job.conflicts]
  for (const c of Array.isArray(args.conflicts) ? (args.conflicts as Conflict[]) : []) {
    if (!c?.detail) continue
    const model = { about: String(c.about ?? ''), between: Array.isArray(c.between) ? c.between : [], detail: c.detail }
    if (!conflicts.some((x) => sameSubject(x, model))) conflicts.push(model)
  }
  for (const c of conflicts) {
    if (!needsHuman.some((n) => n.question.includes(c.about))) needsHuman.push({ question: `Which is right about ${c.about}?`, why: c.detail })
  }

  const summary = String(args.summary ?? '').trim()
  const atRisk = Array.isArray(args.at_risk_items) ? (args.at_risk_items as Report['at_risk_items']) : []
  const flags = unknownNames([summary, ...findings.map((f) => f.statement), ...atRisk.map((a) => `${a.item} ${a.why}`)].join('\n'), known)
  for (const flag of flags) needsHuman.push({ question: `The report mentions ${flag}, which is not in the project data. Is it right?`, why: 'Names that are not in the data may be made up.' })

  const memory = db.listMemory()
  const usage = { models: new Set<string>(), calls: 0, input: 0, output: 0, seconds: 0 }
  for (const a of actions) {
    const u = (a.kind === 'model' ? (a.output as { usage?: unknown })?.usage : (a.output as { model_usage?: unknown })?.model_usage) as
      | { model?: string; calls?: number; input_tokens?: number; output_tokens?: number; seconds?: number }
      | undefined
    if (!u) continue
    if (u.model) usage.models.add(u.model)
    usage.calls += u.calls ?? 1
    usage.input += u.input_tokens ?? 0
    usage.output += u.output_tokens ?? 0
    usage.seconds += u.seconds ?? 0
  }

  return {
    job_id: job.id,
    goal: job.goal,
    status: 'done',
    summary,
    findings,
    actions_taken: actions
      .filter((a) => a.kind !== 'model')
      .map((a) => ({ action_id: a.id, kind: a.kind, name: a.name, summary: `${a.status}${a.idempotencyKey ? ` (once only: ${a.idempotencyKey})` : ''}` })),
    specialists_used: actions
      .filter((a) => a.kind === 'specialist')
      .map((a) => ({ name: a.name, step: a.id, checked_how: String((a.output as { checked_how?: string })?.checked_how ?? '') })),
    memory_used: memory.filter((f) => job.memoryUsed.includes(f.id)).map((f) => ({ id: f.id, fact: f.fact, source: f.source })),
    memory_added: memory.filter((f) => f.createdByJob === job.id).map((f) => ({ id: f.id, fact: f.fact, source: f.source })),
    at_risk_items: atRisk,
    needs_human: needsHuman,
    conflicts,
    flags,
    usage: { model: [...usage.models].join(', '), calls: usage.calls, input_tokens: usage.input, output_tokens: usage.output, seconds: Math.round(usage.seconds * 10) / 10 },
  }
}
