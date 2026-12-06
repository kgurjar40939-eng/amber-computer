import type { AgentDb } from './db'
import type { Project } from './project'
import type { Conflict, Job, ModelFn, Risk, Source } from './types'

// What every tool and specialist gets to work with, and the shape of a tool definition.

export interface ToolContext {
  job: Job
  db: AgentDb
  project: Project
  model: ModelFn
  /** Simulated project date. */
  today: string
  log(line: string): void
}

/** What a tool returns: JSON for the model, and the sources it read (shown in the action log). */
export interface ToolOutput {
  output: unknown
  sources?: Source[]
  /** Disagreements found while running (specialists). They go to job.conflicts and the report. */
  conflicts?: Conflict[]
  /** Model use inside the tool (read_photo, spec_check), counted in the report's usage. */
  usage?: { calls: number; inputTokens: number; outputTokens: number; seconds: number; model: string }
  /** ask_human: the tool call stays open until a person answers it. */
  pending?: boolean
  /** call_specialist: logged as kind "specialist" under this name, with how its output was checked. */
  specialist?: { name: string; checked_how: string; confidence: number }
}

export interface ToolDef {
  name: string
  description: string
  /** JSON schema of the arguments. */
  parameters: Record<string, unknown>
  /** read and reversible run on their own; irreversible needs a human's approval; control steers the job. */
  risk: Risk
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutput>
  /** Irreversible tools: the key that makes the action happen at most once (job + tool + recipient or item). */
  idempotencyKey?(args: Record<string, unknown>, jobId: string): string
  /** Irreversible tools: what the human approves, in one line. */
  summary?(args: Record<string, unknown>): string
  /** Irreversible tools: checks the arguments before a human is asked (e.g. a known recipient). */
  validate?(args: Record<string, unknown>, ctx: ToolContext): void
}

/** A failure worth one automatic retry (a timeout, a busy file), unlike a wrong argument. */
export class TransientError extends Error {}

export function isTransient(error: unknown): boolean {
  if (error instanceof TransientError) return true
  const code = (error as { code?: string })?.code
  return typeof code === 'string' && ['EBUSY', 'EPERM', 'EAGAIN', 'ETIMEDOUT', 'ECONNRESET'].includes(code)
}

/** Reads a string argument, or throws a message the model can act on. */
export function str(args: Record<string, unknown>, name: string, optional = false): string {
  const value = args[name]
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (optional) return ''
  throw new Error(`Missing argument "${name}"`)
}

/** Days from date a to date b (YYYY-MM-DD), negative when b is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
