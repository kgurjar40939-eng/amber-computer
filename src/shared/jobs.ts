// Data shapes for Amber's jobs, shared by the agent core (src/agent), the MCP server and the Jobs
// screen. Plain types only: no code, no Node or browser APIs.

export type JobStatus = 'running' | 'waiting_approval' | 'waiting_event' | 'waiting_human' | 'done' | 'failed'

/** How a job should run, chosen when it is started. */
export interface JobOptions {
  /** plan: Amber plans with read-only tools and waits until a person approves the plan. */
  mode: 'run' | 'plan'
  priority: 'normal' | 'high' | 'urgent'
  /** YYYY-MM-DD on the project calendar, or null. */
  deadline: string | null
  /** summary: a few sentences · report: a detailed report · table: one item per row. */
  output: 'summary' | 'report' | 'table'
  /** Also ask before changing project records, not only before emails and orders. */
  approveRecordChanges: boolean
}

export const DEFAULT_JOB_OPTIONS: JobOptions = { mode: 'run', priority: 'normal', deadline: null, output: 'report', approveRecordChanges: false }

/** Keeps only valid options (from the window or an MCP client), with defaults for the rest. */
export function cleanJobOptions(raw: unknown): JobOptions {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    mode: pick(o.mode, ['run', 'plan'] as const, DEFAULT_JOB_OPTIONS.mode),
    priority: pick(o.priority, ['normal', 'high', 'urgent'] as const, DEFAULT_JOB_OPTIONS.priority),
    deadline: typeof o.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.deadline) ? o.deadline : null,
    output: pick(o.output, ['summary', 'report', 'table'] as const, DEFAULT_JOB_OPTIONS.output),
    approveRecordChanges: o.approveRecordChanges === true,
  }
}
export type ActionKind = 'tool' | 'specialist' | 'model' | 'approval' | 'error' | 'retry'
export type Risk = 'read' | 'reversible' | 'irreversible' | 'control'

/** One step of the plan the Jobs screen shows. */
export interface PlanStep {
  id: number
  step: string
  status: 'pending' | 'doing' | 'done' | 'skipped'
  /** Who does it, e.g. "tool:query_csv" or "specialist:schedule_risk". */
  handler: string
  note?: string
}

/** Where a statement comes from. `quote` must appear in that file's text (checked in code). */
export interface Source {
  file: string
  location: string
  quote: string
}

export interface Finding {
  statement: string
  sources: Source[]
  confidence: number
}

export interface Conflict {
  about: string
  between: string[]
  detail: string
  sources?: Source[]
}

export interface NeedsHuman {
  question: string
  why: string
}

export interface Report {
  job_id: string
  goal: string
  status: JobStatus
  summary: string
  findings: Finding[]
  actions_taken: { action_id: number; kind: ActionKind; name: string; summary: string }[]
  specialists_used: { name: string; step: number; checked_how: string }[]
  memory_used: { id: number; fact: string; source: string }[]
  memory_added: { id: number; fact: string; source: string }[]
  at_risk_items: { item: string; risk: string; why: string; action?: string }[]
  needs_human: NeedsHuman[]
  conflicts: Conflict[]
  /** Names, tags or PO numbers in the report that do not exist in the project data. */
  flags: string[]
  usage: { model: string; calls: number; input_tokens: number; output_tokens: number; seconds: number }
}

/** What a job is waiting for (status waiting_event or waiting_human). */
export interface Waiting {
  /** waiting_event: wake when a new inbox message arrives, or on this date at the latest. */
  until?: string
  new_messages?: boolean
  since_date?: string
  reason?: string
  /** waiting_human: the question and the tool call to answer. */
  question?: string
  why?: string
  tool_call_id?: string
}

export interface Action {
  id: number
  jobId: string
  at: number
  kind: ActionKind
  name: string
  input: unknown
  output: unknown
  sources: Source[]
  status: 'done' | 'failed' | 'pending' | 'rejected'
  idempotencyKey: string | null
  /** Simulated project date when it happened. */
  day: string
}

export interface Approval {
  id: number
  jobId: string
  actionId: number | null
  summary: string
  payload: { tool: string; args: Record<string, unknown>; tool_call_id: string; idempotency_key: string; decision_note?: string }
  status: 'pending' | 'approved' | 'rejected'
  decidedAt: number | null
}

export interface MemoryFact {
  id: number
  fact: string
  source: string
  createdByJob: string | null
  createdAt: number
}

/** Everything the Jobs screen and the MCP server's get_job show about one job. */
export interface JobView {
  id: string
  goal: string
  status: JobStatus
  options: JobOptions
  plan: PlanStep[]
  waiting: Waiting | null
  conflicts: Conflict[]
  report: Report | null
  created_at: number
  updated_at: number
  pending_approvals: { id: number; summary: string; tool: string; args: Record<string, unknown> }[]
  approvals: Approval[]
  actions: Action[]
  memory_used: MemoryFact[]
}

export interface JobSummary {
  id: string
  goal: string
  status: JobStatus
  options: JobOptions
  created_at: number
  updated_at: number
}

/** A specialist as described in the registry (shown on the Jobs screen and by list_specialists). */
export interface SpecialistInfo {
  name: string
  kind: 'plain code' | 'AI'
  purpose: string
  input_schema: Record<string, unknown>
  output: string
}

/** An approval waiting for a person, with the job it belongs to (the Approvals screen). */
export interface PendingApproval {
  id: number
  job_id: string
  job_goal: string
  summary: string
  tool: string
  args: Record<string, unknown>
  asked_at: number | null
}

/** A number on the Overview screen, with where it comes from. */
export interface OverviewMetric {
  label: string
  value: number
  source: string
  /** The items behind the number, e.g. submittal ids. */
  items: string[]
}

export interface Overview {
  today: string
  day: number
  metrics: OverviewMetric[]
  recent: { at: number; actor: string; action: string; job_id: string | null; target: string | null; outcome: string }[]
}

/** The audit log as the Audit screen and get_audit show it. */
export interface AuditView {
  verified: { ok: boolean; checked: number; brokenAt: number | null }
  events: { id: number; at: number; actor: string; action: string; job_id: string | null; target: string | null; outcome: string; details: unknown }[]
}

export interface DayResult {
  today: string
  day: number
  events: string[]
  woken: string[]
}

/** One delivery as the live monitor shows it: what arrived, and what the checks found. */
export interface LiveRow {
  seq: number
  date: string
  time: string
  gate: string
  delivery_note: string
  po_number: string
  item: string
  quantity: number
  unit: string
  vendor: string
  flags: { issue: string; label: string; detail: string; source: string }[]
  /** The problem planted in the dataset for this row ("none" for a normal delivery). */
  planted_issue: string
}

/** "Check your own file": every row of an uploaded delivery file, checked in code. */
export interface FileCheckView {
  file: string
  rows: number
  columns: Record<string, string | null>
  ignored_columns: string[]
  flagged: number
  by_issue: Record<string, number>
  labelled: { agree: number; rows: number } | null
  flagged_rows: { row: number; values: Record<string, string>; flags: { issue: string; label: string; detail: string; source: string }[] }[]
  seconds: number
}

/** The live monitor: a stream of simulated site deliveries, each checked in code as it arrives. */
export interface LiveStatus {
  running: boolean
  speed: 'slow' | 'normal' | 'fast'
  /** Deliveries in the dataset, and how many have been checked so far. */
  total: number
  checked: number
  flagged: number
  by_issue: Record<string, number>
  /** Checked rows where the flags agree with the planted label (flagged if and only if planted). */
  agree: number
  /** The latest deliveries, newest first. */
  recent: LiveRow[]
  started_at: number | null
}
