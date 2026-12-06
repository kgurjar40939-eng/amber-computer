// Data shapes for Amber's jobs, shared by the agent core (src/agent), the MCP server and the Jobs
// screen. Plain types only: no code, no Node or browser APIs.

export type JobStatus = 'running' | 'waiting_approval' | 'waiting_event' | 'waiting_human' | 'done' | 'failed'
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
  payload: { tool: string; args: Record<string, unknown>; tool_call_id: string; idempotency_key: string }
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

export interface DayResult {
  today: string
  day: number
  events: string[]
  woken: string[]
}
