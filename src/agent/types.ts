import type { ToolChatResult, ToolMessage, ToolSpec } from '../main/ai/toolChat'
import type { Conflict, JobOptions, JobStatus, PlanStep, Report, Source, Waiting } from '../shared/jobs'

// Types for the agent core. The data shapes the screen and the MCP server also use live in
// src/shared/jobs.ts and are re-exported here. No Electron imports anywhere under src/agent/.

export type * from '../shared/jobs'
export type { ToolMessage, ToolSpec }

/** A job as stored: the shared fields plus the model conversation so far. */
export interface Job {
  id: string
  goal: string
  status: JobStatus
  options: JobOptions
  plan: PlanStep[]
  messages: ToolMessage[]
  report: Report | null
  conflicts: Conflict[]
  waiting: Waiting | null
  memoryUsed: number[]
  createdAt: number
  updatedAt: number
}

/** The model: messages and tools in, one reply out. The real one is chatWithTools; tests use a fake. */
export type ModelFn = (messages: ToolMessage[], tools: ToolSpec[]) => Promise<ToolChatResult>

/** What a specialist returns: JSON with sources and a confidence, plus how the output was checked. */
export interface SpecialistResult {
  output: Record<string, unknown>
  sources: Source[]
  confidence: number
  checked_how: string
  /** Disagreements the specialist found between its sources. */
  conflicts?: Conflict[]
  usage?: { calls: number; inputTokens: number; outputTokens: number; seconds: number; model: string }
}

