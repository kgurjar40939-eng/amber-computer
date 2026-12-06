import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { isDate, str, type ToolDef } from '../context'
import type { AgentDb } from '../db'
import { addFact } from '../memory'
import type { Project } from '../project'

// Tools that change something.
// - reversible: run on their own and save the old value so the change can be undone.
// - irreversible: need a human's approval first, and run at most once (idempotency key).

const LOG = 'submittal_log.csv'
const EDITABLE = ['status', 'submitted_on', 'last_contact'] as const

/** The project's own address: the one vendor emails are sent to. */
function ourAddress(project: Project): string {
  const counts = new Map<string, number>()
  for (const m of project.messages('inbox')) counts.set(m.to, (counts.get(m.to) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'site-team@example.com'
}

/** Vendor emails from vendors.csv. Amber only writes to addresses that exist in the project. */
function knownRecipients(project: Project): Map<string, string> {
  return new Map(project.readCsv('vendors.csv').rows.map((r) => [(r.values.email ?? '').toLowerCase(), r.values.vendor ?? '']))
}

const shortHash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 10)

const updateSubmittalLog: ToolDef = {
  name: 'update_submittal_log',
  description: 'Changes one row of submittal_log.csv (status, submitted_on, last_contact). The old values are saved so the change can be undone. Give the reason and the file it comes from.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Submittal id, e.g. "S-005"' },
      status: { type: 'string' },
      submitted_on: { type: 'string', description: 'YYYY-MM-DD' },
      last_contact: { type: 'string', description: 'YYYY-MM-DD' },
      reason: { type: 'string', description: 'Why, e.g. "Vantara replied that it was submitted"' },
      source_file: { type: 'string', description: 'The file that justifies the change, e.g. an inbox message' },
    },
    required: ['id', 'reason'],
  },
  risk: 'reversible',
  run: async (args, ctx) => {
    const id = str(args, 'id').toUpperCase()
    const { header, rows } = ctx.project.readCsv(LOG)
    const row = rows.find((r) => r.values.id?.toUpperCase() === id)
    if (!row) throw new Error(`${id} is not in ${LOG}`)
    const changes: Record<string, string> = {}
    for (const column of EDITABLE) {
      const value = str(args, column, true)
      if (!value) continue
      if (column !== 'status' && !isDate(value)) throw new Error(`${column} must be YYYY-MM-DD`)
      changes[column] = value
    }
    if (Object.keys(changes).length === 0) throw new Error('Nothing to change: give status, submitted_on or last_contact')
    // A message that says the submittal is attached, without the attachment, is not a received submittal.
    const source = str(args, 'source_file', true)
    const cited = source ? ctx.project.messages('inbox').find((m) => m.file === source) : undefined
    const missing = cited?.attachments.filter((a) => !ctx.project.exists(a)) ?? []
    const marksReceived = Boolean(changes.submitted_on) || /submitted|received|review|approved/i.test(changes.status ?? '')
    if (missing.length && marksReceived) {
      throw new Error(`${source} names ${missing.join(', ')}, which is not in the project, so the submittal has not been received. Record last_contact only, and ask a human whether to request it again.`)
    }
    const old = Object.fromEntries(Object.keys(changes).map((c) => [c, row.values[c] ?? '']))
    Object.assign(row.values, changes)
    ctx.project.writeCsv(LOG, header, rows)
    return {
      output: { id, row: row.row, old, new: changes, reason: str(args, 'reason'), undo: 'restore the old values' },
      sources: [{ file: LOG, location: `row ${row.row}`, quote: ctx.project.rawLine(LOG, row.row) }, ...(source && ctx.project.exists(source) ? [{ file: source, location: 'whole file', quote: '' }] : [])],
    }
  },
}

const saveDraftEmail: ToolDef = {
  name: 'save_draft_email',
  description: 'Saves an email as a draft in drafts/ (nothing is sent). Use it to prepare messages a human may want to edit.',
  parameters: { type: 'object', properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }, required: ['to', 'subject', 'body'] },
  risk: 'reversible',
  run: async (args, ctx) => {
    const draft = { id: `draft-${shortHash(`${ctx.job.id}${Date.now()}${str(args, 'subject')}`)}`, date: ctx.today, from: ourAddress(ctx.project), to: str(args, 'to'), subject: str(args, 'subject'), body: str(args, 'body'), job_id: ctx.job.id }
    const file = `drafts/${draft.id}.json`
    ctx.project.writeJson(file, draft)
    return { output: { saved: file, undo: 'delete the draft' } }
  },
}

const remember: ToolDef = {
  name: 'remember',
  description:
    'Saves a fact to project memory for later jobs (e.g. "Nimbus Chillers replied 4 days after the chase"). Every fact needs a source: source_file + source_location, or source_action_id from this job. Facts without a source are refused.',
  parameters: {
    type: 'object',
    properties: {
      fact: { type: 'string' },
      source_file: { type: 'string' },
      source_location: { type: 'string' },
      source_action_id: { type: 'number' },
    },
    required: ['fact'],
  },
  risk: 'reversible',
  run: async (args, ctx) => {
    const file = str(args, 'source_file', true)
    const location = str(args, 'source_location', true)
    const actionId = Number(args.source_action_id)
    let source = ''
    if (file) {
      if (!ctx.project.exists(file)) throw new Error(`Source file ${file} does not exist; the fact was not saved`)
      source = `${file}${location ? `, ${location}` : ''}`
    } else if (Number.isFinite(actionId) && actionId > 0) {
      const action = ctx.db.getAction(actionId)
      if (!action || action.jobId !== ctx.job.id) throw new Error(`Action #${actionId} is not part of this job; the fact was not saved`)
      source = `job ${ctx.job.id}, action #${actionId} (${action.name})`
    }
    const fact = addFact(ctx.db, str(args, 'fact'), source, ctx.job.id)
    return { output: { saved: { id: fact.id, fact: fact.fact, source: fact.source }, undo: 'delete the fact' } }
  },
}

const sendEmail: ToolDef = {
  name: 'send_email',
  description:
    'Sends an email to a vendor (writes it to outbox/). Cannot be undone, so a human approves it first; the job waits. Only addresses in vendors.csv are allowed. Never send a second email to the same person in one job: if it was already sent, the tool says so.',
  parameters: { type: 'object', properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }, required: ['to', 'subject', 'body'] },
  risk: 'irreversible',
  idempotencyKey: (args, jobId) => `${jobId}:send_email:${String(args.to ?? '').trim().toLowerCase()}`,
  summary: (args) => `Send an email to ${String(args.to)}: "${String(args.subject)}"`,
  validate: (args, ctx) => {
    const to = str(args, 'to').toLowerCase()
    str(args, 'subject')
    str(args, 'body')
    if (!knownRecipients(ctx.project).has(to)) throw new Error(`${to} is not in vendors.csv; Amber only writes to known contacts`)
  },
  run: async (args, ctx) => {
    const to = str(args, 'to').toLowerCase()
    const vendor = knownRecipients(ctx.project).get(to)
    if (vendor === undefined) throw new Error(`${to} is not in vendors.csv; Amber only writes to known contacts`)
    const key = `${ctx.job.id}:send_email:${to}`
    const id = `out-${shortHash(key)}`
    const file = `outbox/${ctx.today}_${id}.json`
    // A crash after writing but before logging must not send twice: the file name comes from the key.
    const existing = ctx.project.messages('outbox').find((m) => m.id === id)
    if (existing) return { output: { already_sent: true, file: existing.file } }
    ctx.project.writeJson(file, { id, date: ctx.today, from: ourAddress(ctx.project), to, subject: str(args, 'subject'), body: str(args, 'body'), attachments: [], job_id: ctx.job.id, idempotency_key: key })
    return { output: { sent: true, to, vendor, file } }
  },
}

const placeOrder: ToolDef = {
  name: 'place_order',
  description: 'Places an order with a vendor (writes it to outbox/orders/). Cannot be undone, so a human approves it first. Only known item tags and vendors. One order per item per job.',
  parameters: {
    type: 'object',
    properties: { item_tag: { type: 'string' }, vendor: { type: 'string' }, quantity: { type: 'number' }, reason: { type: 'string' } },
    required: ['item_tag', 'vendor', 'quantity', 'reason'],
  },
  risk: 'irreversible',
  idempotencyKey: (args, jobId) => `${jobId}:place_order:${String(args.item_tag ?? '').trim().toUpperCase()}`,
  summary: (args) => `Order ${String(args.quantity)} x ${String(args.item_tag)} from ${String(args.vendor)} (${String(args.reason)})`,
  validate: (args, ctx) => {
    const tag = str(args, 'item_tag').toUpperCase()
    const vendor = str(args, 'vendor').toLowerCase()
    if (!ctx.project.readCsv('purchase_orders.csv').rows.some((r) => r.values.item_tag?.toUpperCase() === tag)) throw new Error(`${tag} is not a known item tag`)
    if (![...knownRecipients(ctx.project).values()].some((v) => v.toLowerCase() === vendor)) throw new Error(`${str(args, 'vendor')} is not in vendors.csv`)
  },
  run: async (args, ctx) => {
    const tag = str(args, 'item_tag').toUpperCase()
    const vendor = str(args, 'vendor')
    const tags = new Set(ctx.project.readCsv('purchase_orders.csv').rows.map((r) => r.values.item_tag?.toUpperCase()))
    if (!tags.has(tag)) throw new Error(`${tag} is not a known item tag`)
    if (![...knownRecipients(ctx.project).values()].some((v) => v.toLowerCase() === vendor.toLowerCase())) throw new Error(`${vendor} is not in vendors.csv`)
    const file = `outbox/orders/${ctx.today}_${tag}.json`
    if (ctx.project.exists(file)) return { output: { already_ordered: true, file } }
    ctx.project.writeJson(file, { date: ctx.today, item_tag: tag, vendor, quantity: Number(args.quantity), reason: str(args, 'reason'), job_id: ctx.job.id })
    return { output: { ordered: true, file } }
  },
}

export const WRITE_TOOLS: ToolDef[] = [updateSubmittalLog, saveDraftEmail, remember, sendEmail, placeOrder]

/** Undoes a reversible action using the old value it saved. */
export function undoAction(db: AgentDb, project: Project, actionId: number): string {
  const action = db.getAction(actionId)
  if (!action || action.status !== 'done') throw new Error(`Action #${actionId} cannot be undone`)
  const out = action.output as Record<string, unknown>
  if (action.name === 'update_submittal_log') {
    const { header, rows } = project.readCsv(LOG)
    const row = rows.find((r) => r.values.id === out.id)
    if (!row) throw new Error(`${String(out.id)} is no longer in the log`)
    Object.assign(row.values, out.old as Record<string, string>)
    project.writeCsv(LOG, header, rows)
    return `Restored ${String(out.id)}`
  }
  if (action.name === 'save_draft_email') {
    rmSync(project.resolve(String(out.saved)), { force: true })
    return `Deleted ${String(out.saved)}`
  }
  if (action.name === 'remember') {
    db.removeMemory(Number((out.saved as { id: number }).id))
    return 'Removed the memory fact'
  }
  throw new Error(`${action.name} is not reversible`)
}
