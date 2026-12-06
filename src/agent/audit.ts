import { createHash } from 'node:crypto'
import type { AgentDb, AuditRow } from './db'
import { redact } from './security'

// The audit log: governance events (jobs started, approvals asked and decided, external actions,
// tools refused by policy, untrusted content flagged, human answers, simulated days). Each row
// stores the hash of the row before it, so changing or deleting an old row breaks the chain and
// verifyAudit() says where. Details are redacted, so no key is ever written here.
// (The per-job action log in the actions table records every model and tool call.)

export type AuditActor = 'user' | 'agent' | 'system'
export type AuditOutcome = 'ok' | 'requested' | 'approved' | 'rejected' | 'denied' | 'failed' | 'flagged'

export interface AuditInput {
  actor: AuditActor
  action: string
  jobId?: string | null
  target?: string | null
  outcome: AuditOutcome
  details?: unknown
}

const GENESIS = '0'.repeat(64)

const hashOf = (prev: string, row: Omit<AuditRow, 'id' | 'hash' | 'prev_hash'>): string =>
  createHash('sha256')
    .update(`${prev}|${JSON.stringify([row.at, row.actor, row.action, row.job_id, row.target, row.outcome, row.details])}`)
    .digest('hex')

/** Records one audit event. Never throws: auditing must not break the action it records. */
export function audit(db: AgentDb, event: AuditInput): void {
  try {
    const row = {
      at: Date.now(),
      actor: event.actor,
      action: event.action,
      job_id: event.jobId ?? null,
      target: event.target ? redact(event.target).slice(0, 300) : null,
      outcome: event.outcome,
      details: redact(JSON.stringify(event.details ?? {})).slice(0, 4000),
    }
    const prev = db.lastAuditHash() ?? GENESIS
    db.insertAudit({ ...row, prev_hash: prev, hash: hashOf(prev, row) })
  } catch {
    // An audit failure is not allowed to stop the job; the action log still has the step.
  }
}

/** Checks the whole chain. brokenAt is the first row whose content or link no longer matches. */
export function verifyAudit(db: AgentDb): { ok: boolean; checked: number; brokenAt: number | null } {
  let prev = GENESIS
  const rows = db.auditRows()
  for (const row of rows) {
    const { id: _id, hash, prev_hash, ...content } = row
    if (prev_hash !== prev || hash !== hashOf(prev, content)) return { ok: false, checked: rows.length, brokenAt: row.id }
    prev = hash
  }
  return { ok: true, checked: rows.length, brokenAt: null }
}

/** Audit events for one job (or all), with details parsed back to JSON. */
export function listAudit(db: AgentDb, filter: { jobId?: string; limit?: number } = {}) {
  return db.auditRows(filter).map((r) => ({ ...r, details: JSON.parse(r.details) as unknown }))
}
