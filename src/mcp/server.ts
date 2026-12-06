import { join, resolve } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { Agent, keysFromEnv, loadDotEnv, realModel, type ModelFn } from '../agent'

// Amber Computer as an MCP server (stdio), so another agent (Kaya's "Amber") can hand it jobs.
// It uses the same agent core as the desktop app. Every result is JSON.
// Run with: npm run mcp. Logs go to stderr; stdout carries the MCP protocol only.

const root = resolve(__dirname, '..', '..')
loadDotEnv(root)
const log = (line: string): void => console.error(`[amber] ${line}`)

// The model is created on each call, so the server starts (and lists its tools) even without keys.
const model: ModelFn = (messages, tools) => realModel(keysFromEnv(), log)(messages, tools)

const agent = new Agent({
  dbPath: process.env.AMBER_DB || join(root, 'amber-jobs.db'),
  projectDir: process.env.AMBER_PROJECT || join(root, 'sample-project'),
  model,
  log,
})

/** Every tool answers with JSON: as text for any client, and as structured content. */
function json(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }], structuredContent: { result: value } }
}

/** Errors come back as JSON too, marked as errors, instead of crashing the server. */
async function safe(fn: () => unknown | Promise<unknown>) {
  try {
    return json(await fn())
  } catch (error) {
    return { ...json({ error: error instanceof Error ? error.message : String(error) }), isError: true }
  }
}

/** Waits until the jobs stop running (finished or waiting), for at most the given seconds. */
async function settle(jobIds: string[], seconds: number | undefined): Promise<void> {
  const deadline = Date.now() + Math.min(50, Math.max(0, seconds ?? 0)) * 1000
  while (Date.now() < deadline && jobIds.some((id) => agent.getJob(id)?.status === 'running')) await new Promise((r) => setTimeout(r, 500))
}

const waitSeconds = z.number().min(0).max(50).optional().describe('Optional: wait up to this many seconds for the job to finish or stop to wait')

const server = new McpServer({ name: 'amber-computer', version: '0.1.0' })

server.registerTool(
  'start_job',
  {
    description:
      'Gives Amber a construction job in plain English (e.g. "Chase every submittal more than a week late"). Starts it in the background and returns its id; follow it with get_job. Irreversible actions wait for approve_action.',
    inputSchema: { goal: z.string().describe('The job, as you would hand it to a colleague'), attachments: z.array(z.string()).optional().describe('Optional file paths (photos, documents) to attach'),
      mode: z.enum(['run', 'plan']).optional().describe('plan: Amber plans with read-only tools and waits for approve_plan before changing anything'),
      priority: z.enum(['normal', 'high', 'urgent']).optional(),
      deadline: z.string().optional().describe('YYYY-MM-DD on the project calendar'),
      output: z.enum(['summary', 'report', 'table']).optional(),
      approve_record_changes: z.boolean().optional().describe('Also ask a person before any project record is changed'),
      wait_seconds: waitSeconds,
    },
  },
  ({ goal, attachments, mode, priority, deadline, output, approve_record_changes, wait_seconds }) =>
    safe(async () => {
      const job = agent.startJob(goal, attachments ?? [], { mode, priority, deadline, output, approveRecordChanges: approve_record_changes })
      await settle([job.id], wait_seconds)
      const now = agent.getJob(job.id)!
      return { job_id: job.id, status: now.status, pending_approvals: now.pending_approvals, note: 'Call get_job to see the plan, the action log, pending approvals and the report.' }
    }),
)

server.registerTool(
  'get_job',
  { description: 'Returns one job: status, plan, pending approvals, conflicts, the full action log and the final report (JSON with sources and confidence).', inputSchema: { job_id: z.string(), wait_seconds: waitSeconds } },
  ({ job_id, wait_seconds }) =>
    safe(async () => {
      await settle([job_id], wait_seconds)
      return agent.getJob(job_id) ?? { error: `No job ${job_id}` }
    }),
)

server.registerTool('list_jobs', { description: 'Lists all jobs with their status.' }, () => safe(() => agent.listJobs()))

server.registerTool(
  'approve_action',
  {
    description: 'Approves or rejects an irreversible action a job is waiting on (sending an email, placing an order). The job continues once nothing is pending.',
    inputSchema: { approval_id: z.number().int(), approve: z.boolean(), wait_seconds: waitSeconds },
  },
  ({ approval_id, approve, wait_seconds }) =>
    safe(async () => {
      const view = agent.decide(approval_id, approve)
      await settle([view.id], wait_seconds)
      return agent.getJob(view.id)
    }),
)

server.registerTool(
  'approve_plan',
  {
    description: 'Approves the plan of a job started with mode "plan", so it may carry it out (emails and orders still need approve_action).',
    inputSchema: { job_id: z.string(), note: z.string().optional().describe('Optional instruction to take into account'), wait_seconds: waitSeconds },
  },
  ({ job_id, note, wait_seconds }) =>
    safe(async () => {
      agent.approvePlan(job_id, note ?? '')
      await settle([job_id], wait_seconds)
      return agent.getJob(job_id)
    }),
)

server.registerTool(
  'answer_question',
  { description: 'Answers a question a job asked (status waiting_human), so it can continue.', inputSchema: { job_id: z.string(), answer: z.string(), wait_seconds: waitSeconds } },
  ({ job_id, answer, wait_seconds }) =>
    safe(async () => {
      agent.answer(job_id, answer)
      await settle([job_id], wait_seconds)
      return agent.getJob(job_id)
    }),
)

server.registerTool(
  'advance_day',
  {
    description: "Moves the project's simulated clock one day forward, applies that day's events (vendor replies, slipped dates, outages) and wakes waiting jobs.",
    inputSchema: { wait_seconds: waitSeconds },
  },
  ({ wait_seconds }) =>
    safe(async () => {
      const day = agent.advanceDay()
      await settle(day.woken, wait_seconds)
      return day
    }),
)

server.registerTool('list_specialists', { description: 'Lists the specialists the agent can call, with their input and output.' }, () => safe(() => agent.listSpecialists()))

server.registerTool('get_memory', { description: 'Lists project memory: facts saved by earlier jobs, each with its source.' }, () => safe(() => agent.getMemory()))

server.registerTool(
  'get_audit',
  {
    description: 'Returns the audit log (jobs started, approvals asked and decided, external actions, refused tools, flagged content) and whether its hash chain is intact.',
    inputSchema: { job_id: z.string().optional().describe('Optional: only this job') },
  },
  ({ job_id }) => safe(() => agent.getAudit(job_id)),
)

server.registerTool(
  'export_job',
  {
    description: 'Returns a job as a readable Markdown report (findings with sources and confidence, risks, conflicts, plan, approvals, action log) or as JSON.',
    inputSchema: { job_id: z.string(), format: z.enum(['md', 'json']).default('md').describe('md (Markdown report) or json') },
  },
  ({ job_id, format }) => safe(() => agent.exportJob(job_id, format)),
)

server.registerTool(
  'delete_job',
  {
    description: 'Deletes a job with its steps and approvals (not while it is working on a step). Emails already sent and memory facts stay; the audit log records the deletion.',
    inputSchema: { job_id: z.string() },
  },
  ({ job_id }) => safe(() => agent.deleteJob(job_id)),
)

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport())
  const resumed = agent.resume()
  log(`MCP server ready (project ${agent.project.root}); resumed ${resumed.length} running job(s)`)
}

main().catch((error) => {
  log(`could not start: ${error instanceof Error ? error.stack : String(error)}`)
  process.exit(1)
})
