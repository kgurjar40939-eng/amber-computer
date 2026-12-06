import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, extname, isAbsolute, join } from 'node:path'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { Agent, keysFromEnv, loadDotEnv, realModel, type ModelFn } from '../agent'
import { attachmentProblem } from '../agent/security'
import { cleanJobOptions } from '../shared/jobs'
import { secretName } from './ai/cloud'
import { emit } from './events'
import { LiveMonitor } from './live'
import { checkDeliveryFile } from '../agent/fileCheck'
import { audit } from '../agent/audit'
import { readFile } from 'node:fs/promises'
import { logActivity } from './storage/db'
import { getSecret } from './storage/secrets'

// The agent core inside the desktop app. Jobs are stored in userData\amber-jobs.db and work on the
// sample project (AMBER_PROJECT, or sample-project/ next to the code; the installed app copies its
// bundled sample project into its data folder on first run). Keys: the ones saved in
// Settings › AI models first, then .env (next to the code, or in the data folder).

let agent: Agent | null = null
const live = new LiveMonitor(() => agent)
let lastFlaggedCsv: { name: string; csv: string } | null = null

/** The messy sample file for "Check your own file": bundled with the app, or in docs/ from source. */
const sampleUploadFile = (): string => (app.isPackaged ? join(process.resourcesPath, 'live-test', 'test-upload-deliveries.csv') : join(app.getAppPath(), 'docs', 'dataset', 'live', 'test-upload-deliveries.csv'))

/** The project folder the agent works on. */
function projectDir(): string {
  if (process.env.AMBER_PROJECT) return process.env.AMBER_PROJECT
  if (!app.isPackaged) return join(app.getAppPath(), 'sample-project')
  // Installed app: work on a copy in the data folder, so a reinstall never overwrites the project.
  const copy = join(app.getPath('userData'), 'sample-project')
  if (!existsSync(copy)) cpSync(join(process.resourcesPath, 'sample-project'), copy, { recursive: true })
  return copy
}

/** Gemini and Groq keys: saved in Settings first, otherwise from .env (read once at start-up). */
async function keys(): Promise<{ gemini: string | null; groq: string | null }> {
  const fromEnv = keysFromEnv()
  return {
    gemini: (await getSecret(secretName('gemini'))) ?? fromEnv.gemini ?? null,
    groq: (await getSecret(secretName('groq'))) ?? fromEnv.groq ?? null,
  }
}

/** Creates the agent and carries on with any job that was running when the app closed. */
export function startJobs(): void {
  loadDotEnv(app.isPackaged ? app.getPath('userData') : app.getAppPath())
  const log = (line: string): void => logActivity('agent', line)
  const model: ModelFn = async (messages, tools) => realModel(await keys(), log)(messages, tools)
  agent = new Agent({
    dbPath: join(app.getPath('userData'), 'amber-jobs.db'),
    projectDir: projectDir(),
    model,
    log,
    onUpdate: (jobId) => emit({ type: 'jobs:update', jobId }),
  })
  const resumed = agent.resume()
  if (resumed.length) log(`Resumed ${resumed.length} job(s) after a restart: ${resumed.join(', ')}`)
}

/** On quit: jobs stop after their current step and stay "running", so they resume next time. */
export function stopJobs(): void {
  if (!agent) return
  agent.requestStop()
  agent.close()
  agent = null
}

/**
 * Deletes every job (and the job audit log) and puts the sample project back to day 1, then starts
 * the agent again. The installed app re-copies its bundled sample project; from source, the
 * reset-sample script rewrites sample-project/.
 */
async function resetSampleProject(): Promise<void> {
  if (process.env.AMBER_PROJECT) throw new Error('Reset works on the built-in sample project only (AMBER_PROJECT is set).')
  await stopAndClearJobs()
  if (app.isPackaged) rmSync(join(app.getPath('userData'), 'sample-project'), { recursive: true, force: true })
  else execFileSync('node', [join(app.getAppPath(), 'scripts', 'reset-sample.mjs')], { cwd: app.getAppPath(), windowsHide: true })
  startJobs()
  logActivity('agent', 'Sample project reset to day 1; all jobs deleted')
  emit({ type: 'jobs:update', jobId: '' })
}

/** Stops the agent after its current step and deletes the jobs database. */
async function stopAndClearJobs(): Promise<void> {
  live.stop()
  const old = agent
  agent = null
  if (old) {
    old.requestStop()
    await Promise.race([old.idle(), new Promise((resolve) => setTimeout(resolve, 15_000))])
    old.close()
  }
  for (const name of DB_FILES) rmSync(join(app.getPath('userData'), name), { force: true })
}
const DB_FILES = ['amber-jobs.db', 'amber-jobs.db-wal', 'amber-jobs.db-shm']

/** The recorded demo run: bundled with the installed app, or demo-snapshot/ next to the code. */
const demoSnapshotDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'demo-snapshot') : join(app.getAppPath(), 'demo-snapshot'))

/**
 * Replaces all jobs and the sample project with a recorded real run (npm run make-demo-snapshot):
 * the four demo jobs, finished over five simulated days (emails approved and sent), project memory and
 * the full audit log, so every screen has real data to show.
 */
async function loadDemoData(): Promise<void> {
  if (process.env.AMBER_PROJECT) throw new Error('Demo data works on the built-in sample project only (AMBER_PROJECT is set).')
  const snapshot = demoSnapshotDir()
  if (!existsSync(join(snapshot, 'amber-jobs.db'))) throw new Error('This build does not include the demo data.')
  await stopAndClearJobs()
  for (const name of DB_FILES) if (existsSync(join(snapshot, name))) cpSync(join(snapshot, name), join(app.getPath('userData'), name))
  const project = app.isPackaged ? join(app.getPath('userData'), 'sample-project') : join(app.getAppPath(), 'sample-project')
  rmSync(project, { recursive: true, force: true })
  cpSync(join(snapshot, 'sample-project'), project, { recursive: true })
  startJobs()
  logActivity('agent', 'Loaded the demo data (a recorded real run)')
  emit({ type: 'jobs:update', jobId: '' })
}

function jobs(): Agent {
  if (!agent) throw new Error('Jobs are not ready yet')
  return agent
}

/** The IPC handlers for the Jobs screen, with the same argument checks as the other handlers. */
export function registerJobHandlers(
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void,
  channels: Record<string, string>,
  getWindow: () => BrowserWindow | null,
): void {
  const text = (value: unknown, name: string, max: number): string => {
    if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${name} must be text (at most ${max} characters)`)
    return value.trim()
  }
  const files = (value: unknown): string[] => {
    if (!Array.isArray(value) || value.length > 20) throw new Error('Attach at most 20 files')
    return value.map((p) => {
      // A full path from the file picker, or a path inside the project (the example job's photo).
      const given = text(p, 'File', 1000)
      const path = isAbsolute(given) ? given : join(projectDir(), given)
      if (!existsSync(path)) throw new Error(`${given} does not exist`)
      return path
    })
  }

  handle(channels.jobsList!, () => jobs().listJobs())
  handle(channels.jobsGet!, (id) => jobs().getJob(text(id, 'Job id', 100)))
  handle(channels.jobsStart!, (goal, attachments, options) => {
    const job = jobs().startJob(text(goal, 'Job', 20_000), files(attachments ?? []), cleanJobOptions(options))
    return { id: job.id, goal: job.goal, status: job.status, options: job.options, created_at: job.createdAt, updated_at: job.updatedAt }
  })
  handle(channels.jobsApprovePlan!, (jobId, note) => jobs().approvePlan(text(jobId, 'Job id', 100), typeof note === 'string' ? note.slice(0, 4000) : ''))
  handle(channels.jobsApprovals!, () => jobs().pendingApprovals())
  handle(channels.jobsAudit!, (jobId) => jobs().getAudit(jobId === null || jobId === undefined ? undefined : text(jobId, 'Job id', 100)))
  handle(channels.jobsOverview!, () => jobs().overview())
  handle(channels.jobsCheckFile!, (path) => {
    const given = text(path, 'File', 1000)
    const full = isAbsolute(given) ? given : join(projectDir(), given)
    return attachmentProblem(full)
  })
  handle(channels.jobsKeysStatus!, async () => {
    const k = await keys()
    return { gemini: Boolean(k.gemini), groq: Boolean(k.groq) }
  })
  handle(channels.jobsDecide!, (approvalId, approve, note) => {
    if (typeof approvalId !== 'number' || !Number.isInteger(approvalId)) throw new Error('Approval id must be a whole number')
    if (typeof approve !== 'boolean') throw new Error('Approve must be true or false')
    return jobs().decide(approvalId, approve, typeof note === 'string' ? note.slice(0, 2000) : '')
  })
  handle(channels.jobsAnswer!, (jobId, answer) => jobs().answer(text(jobId, 'Job id', 100), text(answer, 'Answer', 4000)))
  handle(channels.jobsNextDay!, () => jobs().advanceDay())
  handle(channels.jobsToday!, () => jobs().today())
  handle(channels.jobsSpecialists!, () => jobs().listSpecialists())
  handle(channels.jobsMemory!, () => jobs().getMemory())
  handle(channels.jobsDelete!, (jobId) => jobs().deleteJob(text(jobId, 'Job id', 100)))
  handle(channels.jobsExport!, async (jobId, format) => {
    if (format !== 'md' && format !== 'json') throw new Error('Export as md or json')
    const { fileName, content } = jobs().exportJob(text(jobId, 'Job id', 100), format)
    const window = getWindow()
    const options = {
      title: format === 'md' ? 'Save the report (Markdown)' : 'Save the job (JSON)',
      defaultPath: join(app.getPath('documents'), fileName),
      filters: format === 'md' ? [{ name: 'Markdown', extensions: ['md'] }] : [{ name: 'JSON', extensions: ['json'] }],
    }
    const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    await writeFile(result.filePath, content, 'utf8')
    return result.filePath
  })
  handle(channels.jobsResetSample!, async () => {
    const window = getWindow()
    const options = {
      type: 'warning' as const,
      buttons: ['Reset to day 1', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Reset the sample project',
      message: 'Delete every job and start the sample project again from day 1?',
      detail: 'All jobs, approvals, the job audit log and the simulated emails are removed, and the sample files go back to how they were. Memory learned by jobs is removed too. This cannot be undone.',
    }
    const answer = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
    if (answer.response !== 0) return false
    await resetSampleProject()
    return true
  })
  handle(channels.jobsLoadDemo!, async () => {
    const window = getWindow()
    const options = {
      type: 'question' as const,
      buttons: ['Load demo data', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: 'Load the demo data',
      message: 'Fill Amber with a finished real run?',
      detail: 'Your current jobs are replaced by a recorded run on the sample project: the four demo jobs, finished over five simulated days (chase emails approved and sent, vendor replies, the log updated, reports with sources and confidence), project memory and the audit log. Reset sample data starts again from day 1.',
    }
    const answer = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
    if (answer.response !== 0) return false
    await loadDemoData()
    return true
  })
  handle(channels.liveStart!, (speed) => live.start(speed === 'slow' || speed === 'fast' ? speed : 'normal'))
  handle(channels.liveStop!, () => live.stop())
  handle(channels.liveRestart!, () => live.restart())
  handle(channels.liveStatus!, () => live.get())
  handle(channels.liveCheckFile!, async (sample) => {
    let path = sampleUploadFile()
    if (sample !== true) {
      const window = getWindow()
      const options = { title: 'Check a file of deliveries', properties: ['openFile' as const], filters: [{ name: 'CSV or tab-separated', extensions: ['csv', 'tsv', 'txt'] }] }
      const picked = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
      if (picked.canceled || !picked.filePaths[0]) return null
      path = picked.filePaths[0]
    }
    const data = await readFile(path)
    if (data.length > 200 * 1024 * 1024) throw new Error('The file is larger than 200 MB')
    const t0 = Date.now()
    const name = basename(path) || 'file.csv'
    const result = checkDeliveryFile(name, new Uint8Array(data), live.poLines())
    lastFlaggedCsv = { name, csv: result.csv }
    if (agent) audit(agent.db, { actor: 'user', action: 'live.file_checked', target: name, outcome: result.flagged ? 'flagged' : 'ok', details: { rows: result.rows, flagged: result.flagged, by_issue: result.by_issue, columns: result.columns } })
    const { csv: _csv, ...view } = result
    return { ...view, flagged_rows: view.flagged_rows.slice(0, 300), seconds: (Date.now() - t0) / 1000 }
  })
  handle(channels.liveSaveFlagged!, async () => {
    if (!lastFlaggedCsv) throw new Error('Check a file first')
    const window = getWindow()
    const options = { title: 'Save the flagged rows', defaultPath: join(app.getPath('documents'), basename(lastFlaggedCsv.name, extname(lastFlaggedCsv.name)) + '-flagged.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] }
    const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    await writeFile(result.filePath, lastFlaggedCsv.csv, 'utf8')
    return result.filePath
  })
  handle(channels.jobsOpenProject!, async () => {
    const error = await shell.openPath(projectDir())
    if (error) throw new Error(`Could not open the sample data folder: ${error}`)
  })
  handle(channels.jobsPickFile!, async () => {
    const window = getWindow()
    const options = {
      title: 'Attach a site photo or document',
      defaultPath: join(projectDir(), 'photos'),
      properties: ['openFile' as const],
      filters: [{ name: 'Photos and documents', extensions: ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'docx', 'xlsx', 'csv', 'txt'] }],
    }
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
}
