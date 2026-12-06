import { copyFileSync, mkdirSync } from 'node:fs'
import { basename, isAbsolute, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AgentDb } from './db'
import { advanceDay } from './days'
import type { DayResult } from '../shared/jobs'
import { JobRunner } from './loop'
import { relevantMemory } from './memory'
import { Project } from './project'
import { firstMessage, SYSTEM_PROMPT } from './prompt'
import { describeSpecialists } from './specialists/registry'
import { describeTools } from './tools'
import { undoAction } from './tools/write'
import { attachmentProblem, redact } from './security'
import { audit, listAudit, verifyAudit } from './audit'
import { DEFAULT_POLICY, type Policy } from './policy'
import { buildOverview } from './overview'
import { jobMarkdown } from './export'
import { cleanJobOptions } from '../shared/jobs'
import type { JobOptions, Overview, PendingApproval } from '../shared/jobs'
import type { Job, JobSummary, JobView, MemoryFact, ModelFn, SpecialistInfo } from './types'

// The agent core's public face, shared by the desktop app (IPC), the MCP server and the tests.
// No Electron imports anywhere under src/agent/.

export interface AgentOptions {
  /** The agent's SQLite file: userData\amber-jobs.db in the app, AMBER_DB or ./amber-jobs.db outside it. */
  dbPath: string
  /** The project folder (sample-project/). */
  projectDir: string
  model: ModelFn
  log?: (line: string) => void
  onUpdate?: (jobId: string) => void
  /** Which tools may run and which need approval. Default: irreversible tools need a human. */
  policy?: Policy
}

export class Agent {
  readonly db: AgentDb
  /** Set by the desktop app's live monitor: deliveries checked and flagged, for the Overview. */
  liveSummary: { checked: number; flagged: number; items: string[] } | null = null
  readonly project: Project
  private readonly runner: JobRunner
  private readonly active = new Map<string, Promise<void>>()
  private readonly log: (line: string) => void
  private readonly onUpdate: (jobId: string) => void
  private stopping = false
  /** This process's id for task leases. */
  private readonly owner = `agent-${process.pid}-${randomUUID().slice(0, 8)}`

  constructor(options: AgentOptions) {
    this.db = new AgentDb(options.dbPath)
    this.project = new Project(options.projectDir)
    // Every log line passes through redact(), so a key in an error message is never written out.
    const log = options.log ?? (() => undefined)
    this.log = (line) => log(redact(line))
    this.onUpdate = options.onUpdate ?? (() => undefined)
    this.runner = new JobRunner({
      db: this.db,
      project: this.project,
      model: options.model,
      log: this.log,
      onUpdate: (id) => this.onUpdate(id),
      shouldStop: () => this.stopping,
      owner: this.owner,
      policy: options.policy ?? DEFAULT_POLICY,
    })
  }

  /** Copies attached files from elsewhere into the project, so tools can read them. */
  private attach(paths: string[]): string[] {
    return paths.map((p) => {
      // A path inside the project must stay inside it (resolve refuses ../ and links that lead out).
      if (!isAbsolute(p)) return this.project.rel(this.project.resolve(p))
      const inside = relative(this.project.root, p)
      if (!inside.startsWith('..') && !isAbsolute(inside)) return this.project.rel(this.project.resolve(inside))
      // A file from elsewhere: documents and photos only, never from protected folders.
      const problem = attachmentProblem(p)
      if (problem) {
        audit(this.db, { actor: 'user', action: 'attachment.refused', target: p, outcome: 'denied', details: { reason: problem } })
        throw new Error(problem)
      }
      const folder = /\.(png|jpe?g|webp)$/i.test(p) ? 'photos' : 'uploads'
      mkdirSync(join(this.project.root, folder), { recursive: true })
      const target = join(this.project.root, folder, basename(p))
      if (target !== p) copyFileSync(p, target)
      return `${folder}/${basename(p)}`
    })
  }

  /**
   * Creates a job from a goal in plain English and starts it in the background. Options: plan-only
   * mode, priority, deadline, output format and extra approvals (defaults when left out).
   */
  startJob(goal: string, attachments: string[] = [], options: Partial<JobOptions> = {}): Job {
    const clean = goal.trim()
    if (!clean) throw new Error('A job needs a goal')
    const settings = cleanJobOptions(options)
    const files = this.attach(attachments)
    const memory = relevantMemory(this.db, clean)
    const now = Date.now()
    const job: Job = {
      id: `job-${randomUUID().slice(0, 8)}`,
      goal: clean,
      status: 'running',
      options: settings,
      plan: [],
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: firstMessage(clean, files, memory, this.project.today().today, settings) },
      ],
      report: null,
      conflicts: [],
      waiting: null,
      memoryUsed: memory.map((m) => m.id),
      createdAt: now,
      updatedAt: now,
    }
    this.db.insertJob(job)
    audit(this.db, { actor: 'user', action: 'job.started', jobId: job.id, target: clean, outcome: 'ok', details: { attachments: files, memory_given: job.memoryUsed, options: settings } })
    this.log(`started ${job.id}: ${clean}`)
    void this.kick(job.id)
    return job
  }

  /** Runs a job in the background unless it is already running. */
  kick(jobId: string): Promise<void> {
    const running = this.active.get(jobId)
    if (running) return running
    const promise = this.runner
      .run(jobId)
      .then((ran) => {
        // Another process is running it (or crashed while running it): look again when its lease ends.
        if (!ran && !this.stopping && this.db.getJob(jobId)) {
          const until = this.db.leaseOf(jobId).until ?? Date.now()
          setTimeout(() => void this.kick(jobId), Math.max(1000, until - Date.now() + 1000)).unref()
        }
      })
      .catch((error) => this.log(`${jobId} stopped with an error: ${error instanceof Error ? error.stack : String(error)}`))
      .finally(() => this.active.delete(jobId))
    this.active.set(jobId, promise)
    return promise
  }

  /** Resolves when no job is running in the background. */
  async idle(): Promise<void> {
    while (this.active.size > 0) await Promise.all([...this.active.values()])
  }

  /** After a restart: jobs left "running" carry on from their saved conversation. */
  resume(): string[] {
    const ids = this.db.jobsWithStatus('running').map((j) => j.id)
    for (const id of ids) void this.kick(id)
    return ids
  }

  /** Asks running jobs to stop after the current step; they stay "running" and resume on the next start. */
  requestStop(): void {
    this.stopping = true
  }

  /** Stops after the current step and waits until nothing is running. */
  async stop(): Promise<void> {
    this.requestStop()
    await this.idle()
  }

  close(): void {
    this.db.close()
  }

  getJob(id: string): JobView | null {
    const job = this.db.getJob(id)
    if (!job) return null
    const approvals = this.db.approvalsFor(id)
    return {
      id: job.id,
      goal: job.goal,
      status: job.status,
      options: job.options,
      plan: job.plan,
      waiting: job.waiting,
      conflicts: job.conflicts,
      report: job.report,
      created_at: job.createdAt,
      updated_at: job.updatedAt,
      pending_approvals: approvals.filter((a) => a.status === 'pending').map((a) => ({ id: a.id, summary: a.summary, tool: a.payload.tool, args: a.payload.args })),
      approvals,
      actions: this.db.actionsFor(id),
      memory_used: this.db.listMemory().filter((f) => job.memoryUsed.includes(f.id)),
    }
  }

  /**
   * Deletes a job with its steps and approvals. Not while it is working on a step. Emails already
   * in the outbox and memory facts stay; the audit log records the deletion.
   */
  deleteJob(jobId: string): { deleted: string } {
    const job = this.db.getJob(jobId)
    if (!job) throw new Error(`There is no job ${jobId}`)
    if (this.active.has(jobId)) throw new Error('Amber is working on this job right now. Wait until it pauses or finishes, then delete it.')
    const steps = this.db.actionsFor(jobId).length
    this.db.deleteJob(jobId)
    audit(this.db, { actor: 'user', action: 'job.deleted', jobId, target: job.goal, outcome: 'ok', details: { status: job.status, steps } })
    this.log(`deleted ${jobId}`)
    this.onUpdate(jobId)
    return { deleted: jobId }
  }

  /** A job as a readable Markdown report or as JSON (everything shown on screen), for saving or sharing. */
  exportJob(jobId: string, format: 'md' | 'json'): { fileName: string; content: string } {
    const view = this.getJob(jobId)
    if (!view) throw new Error(`There is no job ${jobId}`)
    audit(this.db, { actor: 'user', action: 'job.exported', jobId, target: view.goal, outcome: 'ok', details: { format } })
    const content = format === 'json' ? JSON.stringify({ exported_at: new Date().toISOString(), project_day: this.project.today(), ...view }, null, 2) : jobMarkdown(view, this.project.today().today)
    return { fileName: `${jobId}.${format}`, content: redact(content) }
  }

  listJobs(): JobSummary[] {
    return this.db.listJobs().map((j) => ({ id: j.id, goal: j.goal, status: j.status, options: j.options, created_at: j.createdAt, updated_at: j.updatedAt }))
  }

  /**
   * A person approves the plan of a plan-only job: from now on it may change records and ask for
   * emails and orders (which still need their own approval). An optional note goes to the agent.
   */
  approvePlan(jobId: string, note = ''): JobView {
    const job = this.db.getJob(jobId)
    if (!job || job.options.mode !== 'plan') throw new Error(`${jobId} is not waiting for a plan approval`)
    if (job.status !== 'waiting_human') throw new Error(`${jobId} has not finished planning yet`)
    job.options = { ...job.options, mode: 'run' }
    this.db.saveJob(job)
    audit(this.db, { actor: 'user', action: 'plan.approved', jobId, target: job.goal, outcome: 'approved', details: { note } })
    return this.answer(jobId, `The plan is approved. Carry it out now${note.trim() ? `, taking this into account: ${note.trim()}` : ''}. Changes to records are allowed; emails and orders still go to a person for approval.`)
  }

  /** Every approval waiting for a person, across all jobs (the Approvals screen). */
  pendingApprovals(): PendingApproval[] {
    return this.db.listJobs().flatMap((job) =>
      this.db
        .approvalsFor(job.id)
        .filter((a) => a.status === 'pending')
        .map((a) => ({
          id: a.id,
          job_id: job.id,
          job_goal: job.goal,
          summary: a.summary,
          tool: a.payload.tool,
          args: a.payload.args,
          asked_at: a.actionId ? (this.db.getAction(a.actionId)?.at ?? null) : null,
        })),
    )
  }

  /** The Overview screen: counts with their sources, and recent audit events. */
  overview(): Overview {
    return buildOverview(this)
  }

  /** A human approves or rejects an irreversible action. The job continues once nothing is pending. */
  decide(approvalId: number, approve: boolean, note = ''): JobView {
    const approval = this.db.getApproval(approvalId)
    if (!approval) throw new Error(`There is no approval #${approvalId}`)
    if (approval.status !== 'pending') throw new Error(`Approval #${approvalId} was already ${approval.status}`)
    const job = this.db.getJob(approval.jobId)!
    this.db.transaction(() => {
      this.db.decideApproval(approvalId, approve, note.trim().slice(0, 2000))
      this.db.addAction({ jobId: job.id, kind: 'approval', name: approval.payload.tool, input: { approval_id: approvalId }, output: { decision: approve ? 'approved' : 'rejected', by: 'human' }, status: approve ? 'done' : 'rejected', day: this.project.today().today })
      const stillPending = this.db.approvalsFor(job.id).some((a) => a.status === 'pending')
      if (!stillPending && job.status === 'waiting_approval') {
        job.status = 'running'
        this.db.saveJob(job)
      }
    })
    audit(this.db, { actor: 'user', action: 'approval.decided', jobId: job.id, target: approval.summary, outcome: approve ? 'approved' : 'rejected', details: { approval_id: approvalId, tool: approval.payload.tool, idempotency_key: approval.payload.idempotency_key, changes_requested: note || undefined } })
    this.onUpdate(job.id)
    if (this.db.getJob(job.id)!.status === 'running') void this.kick(job.id)
    return this.getJob(job.id)!
  }

  /** A human answers the question a job asked (ask_human, or a pause). */
  answer(jobId: string, text: string): JobView {
    const job = this.db.getJob(jobId)
    if (!job || job.status !== 'waiting_human') throw new Error(`${jobId} is not waiting for an answer`)
    const callId = job.waiting?.tool_call_id
    const question = job.waiting?.question
    job.messages.push(callId ? { role: 'tool', tool_call_id: callId, content: JSON.stringify({ human_answer: text }) } : { role: 'user', content: `Answer from the project manager: ${text}` })
    job.status = 'running'
    job.waiting = null
    this.db.transaction(() => {
      this.db.addAction({ jobId, kind: 'tool', name: 'human_answer', input: { question }, output: { answer: text }, status: 'done', day: this.project.today().today })
      this.db.saveJob(job)
    })
    audit(this.db, { actor: 'user', action: 'human.answered', jobId, target: question ?? null, outcome: 'ok', details: { answer: text.slice(0, 500) } })
    void this.kick(jobId)
    return this.getJob(jobId)!
  }

  /** Moves the simulated clock one day forward, applies its events and wakes waiting jobs. */
  advanceDay(): DayResult {
    const result = advanceDay(this.project, this.db)
    audit(this.db, { actor: 'user', action: 'day.advanced', target: result.today, outcome: 'ok', details: { events: result.events, woken: result.woken } })
    this.log(`day ${result.day} (${result.today}): ${result.events.length} events, woke ${result.woken.length} job(s)`)
    for (const id of result.woken) void this.kick(id)
    return result
  }

  today(): { today: string; day: number } {
    return this.project.today()
  }

  listSpecialists(): SpecialistInfo[] {
    return describeSpecialists()
  }

  listTools() {
    return describeTools()
  }

  getMemory(): MemoryFact[] {
    return this.db.listMemory()
  }

  /** The audit log (all jobs, or one), and whether its hash chain is intact. */
  getAudit(jobId?: string) {
    return { verified: verifyAudit(this.db), events: listAudit(this.db, { jobId, limit: 2000 }) }
  }

  undo(actionId: number): string {
    return undoAction(this.db, this.project, actionId)
  }
}

export { loadDotEnv, keysFromEnv, realModel } from './model'
export type { Job, JobStatus, JobView, Report, MemoryFact, Action, Approval, ModelFn } from './types'
