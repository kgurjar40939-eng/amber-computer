import { DatabaseSync } from 'node:sqlite'
import type { Action, ActionKind, Approval, Job, JobStatus, MemoryFact, Source } from './types'

// The agent's own SQLite file (node:sqlite). In the app: userData\amber-jobs.db; outside the app:
// AMBER_DB or ./amber-jobs.db. Every step is saved in one transaction, so a restart never loses or
// repeats work.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','waiting_approval','waiting_event','waiting_human','done','failed')),
  plan TEXT NOT NULL DEFAULT '[]',
  messages TEXT NOT NULL DEFAULT '[]',
  report TEXT,
  conflicts TEXT NOT NULL DEFAULT '[]',
  waiting TEXT,
  memory_used TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  at INTEGER NOT NULL,
  day TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('tool','specialist','model','approval','error','retry')),
  name TEXT NOT NULL,
  input TEXT NOT NULL DEFAULT 'null',
  output TEXT NOT NULL DEFAULT 'null',
  sources TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  idempotency_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS actions_by_job ON actions(job_id, id);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  action_id INTEGER,
  summary TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
  decided_at INTEGER
);
CREATE TABLE IF NOT EXISTS project_memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fact TEXT NOT NULL,
  source TEXT NOT NULL CHECK (length(trim(source)) > 0),
  created_by_job TEXT,
  created_at INTEGER NOT NULL
);`

const parse = <T>(text: string | null, fallback: T): T => {
  if (text === null) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

interface JobRow {
  id: string
  goal: string
  status: JobStatus
  plan: string
  messages: string
  report: string | null
  conflicts: string
  waiting: string | null
  memory_used: string
  created_at: number
  updated_at: number
}

interface ActionRow {
  id: number
  job_id: string
  at: number
  day: string
  kind: ActionKind
  name: string
  input: string
  output: string
  sources: string
  status: Action['status']
  idempotency_key: string | null
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  goal: r.goal,
  status: r.status,
  plan: parse(r.plan, []),
  messages: parse(r.messages, []),
  report: parse(r.report, null),
  conflicts: parse(r.conflicts, []),
  waiting: parse(r.waiting, null),
  memoryUsed: parse(r.memory_used, []),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const toAction = (r: ActionRow): Action => ({
  id: r.id,
  jobId: r.job_id,
  at: r.at,
  day: r.day,
  kind: r.kind,
  name: r.name,
  input: parse(r.input, null),
  output: parse(r.output, null),
  sources: parse<Source[]>(r.sources, []),
  status: r.status,
  idempotencyKey: r.idempotency_key,
})

export interface NewAction {
  jobId: string
  kind: ActionKind
  name: string
  input?: unknown
  output?: unknown
  sources?: Source[]
  status: Action['status']
  idempotencyKey?: string | null
  day: string
}

/** All database access for the agent, as small named functions. */
export class AgentDb {
  readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  /** Runs `fn` in one transaction: everything in it is saved together or not at all. */
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // Jobs -----------------------------------------------------------------------------------

  insertJob(job: Job): void {
    this.db
      .prepare('INSERT INTO jobs (id, goal, status, plan, messages, report, conflicts, waiting, memory_used, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(job.id, job.goal, job.status, JSON.stringify(job.plan), JSON.stringify(job.messages), job.report ? JSON.stringify(job.report) : null, JSON.stringify(job.conflicts), job.waiting ? JSON.stringify(job.waiting) : null, JSON.stringify(job.memoryUsed), job.createdAt, job.updatedAt)
  }

  saveJob(job: Job): void {
    job.updatedAt = Date.now()
    this.db
      .prepare('UPDATE jobs SET status = ?, plan = ?, messages = ?, report = ?, conflicts = ?, waiting = ?, memory_used = ?, updated_at = ? WHERE id = ?')
      .run(job.status, JSON.stringify(job.plan), JSON.stringify(job.messages), job.report ? JSON.stringify(job.report) : null, JSON.stringify(job.conflicts), job.waiting ? JSON.stringify(job.waiting) : null, JSON.stringify(job.memoryUsed), job.updatedAt, job.id)
  }

  getJob(id: string): Job | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as JobRow | undefined
    return row ? toJob(row) : null
  }

  listJobs(): Job[] {
    return (this.db.prepare('SELECT * FROM jobs ORDER BY created_at DESC').all() as unknown as JobRow[]).map(toJob)
  }

  jobsWithStatus(status: JobStatus): Job[] {
    return (this.db.prepare('SELECT * FROM jobs WHERE status = ? ORDER BY created_at').all(status) as unknown as JobRow[]).map(toJob)
  }

  // Actions --------------------------------------------------------------------------------

  addAction(a: NewAction): Action {
    const result = this.db
      .prepare('INSERT INTO actions (job_id, at, day, kind, name, input, output, sources, status, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(a.jobId, Date.now(), a.day, a.kind, a.name, JSON.stringify(a.input ?? null), JSON.stringify(a.output ?? null), JSON.stringify(a.sources ?? []), a.status, a.idempotencyKey ?? null)
    return this.getAction(Number(result.lastInsertRowid))!
  }

  getAction(id: number): Action | null {
    const row = this.db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as unknown as ActionRow | undefined
    return row ? toAction(row) : null
  }

  actionsFor(jobId: string): Action[] {
    return (this.db.prepare('SELECT * FROM actions WHERE job_id = ? ORDER BY id').all(jobId) as unknown as ActionRow[]).map(toAction)
  }

  /** The successful action with this idempotency key, if it already ran. */
  actionWithKey(key: string): Action | null {
    const row = this.db.prepare("SELECT * FROM actions WHERE idempotency_key = ? AND status = 'done'").get(key) as unknown as ActionRow | undefined
    return row ? toAction(row) : null
  }

  // Approvals ------------------------------------------------------------------------------

  addApproval(jobId: string, summary: string, payload: Approval['payload']): Approval {
    const result = this.db.prepare("INSERT INTO approvals (job_id, summary, payload, status) VALUES (?, ?, ?, 'pending')").run(jobId, summary, JSON.stringify(payload))
    return this.getApproval(Number(result.lastInsertRowid))!
  }

  getApproval(id: number): Approval | null {
    const r = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as
      | { id: number; job_id: string; action_id: number | null; summary: string; payload: string; status: Approval['status']; decided_at: number | null }
      | undefined
    return r ? { id: r.id, jobId: r.job_id, actionId: r.action_id, summary: r.summary, payload: parse(r.payload, {} as Approval['payload']), status: r.status, decidedAt: r.decided_at } : null
  }

  approvalsFor(jobId: string): Approval[] {
    const ids = this.db.prepare('SELECT id FROM approvals WHERE job_id = ? ORDER BY id').all(jobId) as { id: number }[]
    return ids.map((r) => this.getApproval(r.id)!)
  }

  approvalForCall(jobId: string, toolCallId: string): Approval | null {
    return this.approvalsFor(jobId).find((a) => a.payload.tool_call_id === toolCallId) ?? null
  }

  decideApproval(id: number, approve: boolean): void {
    this.db.prepare('UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', Date.now(), id)
  }

  linkApproval(id: number, actionId: number): void {
    this.db.prepare('UPDATE approvals SET action_id = ? WHERE id = ?').run(actionId, id)
  }

  // Project memory -------------------------------------------------------------------------

  addMemory(fact: string, source: string, jobId: string | null): MemoryFact {
    const result = this.db.prepare('INSERT INTO project_memory (fact, source, created_by_job, created_at) VALUES (?, ?, ?, ?)').run(fact, source, jobId, Date.now())
    return this.getMemory(Number(result.lastInsertRowid))!
  }

  getMemory(id: number): MemoryFact | null {
    const r = this.db.prepare('SELECT * FROM project_memory WHERE id = ?').get(id) as
      | { id: number; fact: string; source: string; created_by_job: string | null; created_at: number }
      | undefined
    return r ? { id: r.id, fact: r.fact, source: r.source, createdByJob: r.created_by_job, createdAt: r.created_at } : null
  }

  listMemory(): MemoryFact[] {
    const ids = this.db.prepare('SELECT id FROM project_memory ORDER BY id').all() as { id: number }[]
    return ids.map((r) => this.getMemory(r.id)!)
  }

  removeMemory(id: number): void {
    this.db.prepare('DELETE FROM project_memory WHERE id = ?').run(id)
  }
}
