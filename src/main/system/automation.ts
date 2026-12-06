import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { Notification, shell } from 'electron'
import type { AutomationStep, StepResult } from '@shared/types'
import { planRoute, routeChat } from '../ai/router'
import { canNotify } from '../events'
import { logActivity } from '../storage/db'
import { getSettings } from '../storage/settings'
import { commandBlockedReason, grantFor, sensitiveReason } from './paths'
import { resolveGranted, sensitiveRoots } from './permissions'
import { parseSteps } from './textTools'

// The permission layer: the model can only *propose* steps. Each step is shown with exactly
// what it will do and runs only when you press Run. Steps are re-checked here, in the main
// process, at the moment they run.

let drafting: AbortController | null = null
const running = new Set<ChildProcess>()
/** On Windows a killed process just exits with code 1, so remember which ones Amber stopped. */
const stopped = new WeakSet<ChildProcess>()

/** The shape Ollama is told to produce, so even a small model returns valid steps. */
const STEPS_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['run_command', 'open_url', 'open_path', 'write_file', 'notify'] },
          why: { type: 'string' },
          command: { type: 'string' },
          cwd: { type: 'string' },
          url: { type: 'string' },
          path: { type: 'string' },
          content: { type: 'string' },
          message: { type: 'string' },
        },
        required: ['type', 'why'],
      },
    },
  },
  required: ['steps'],
}

const PLANNER_PROMPT = (grants: string[]): string => `You are the Amber automation planner for a Windows 11 laptop.
Turn the user's request into a short list of concrete steps. Reply with ONLY JSON of the form {"steps": [ ... ]}, no prose.
Each step is one of:
{"type":"run_command","command":"<one PowerShell command>","cwd":"<granted folder>","why":"<short reason>"}
{"type":"open_url","url":"https://…","why":"…"}
{"type":"open_path","path":"<file or folder inside a granted folder>","why":"…"}
{"type":"write_file","path":"<new file inside a granted folder>","content":"<text>","why":"…"}
{"type":"notify","message":"<short text>","why":"…"}
Rules: use at most 6 steps; only use these folders: ${grants.length ? grants.map((g) => JSON.stringify(g)).join(', ') : '(none granted — only open_url and notify are possible)'}.
Never touch Windows, Program Files, AppData, the registry, credentials or system settings. Never download or run code from the internet.
Commands are Windows PowerShell, not bash: no "echo -n", no "ls -la", no "\\n" escapes.
To create a file with text, use a write_file step (put the real text, with real line breaks, in "content"), not a command.
To list a folder, use run_command with: Get-ChildItem -Path "<folder>" | Select-Object Name, Length
Prefer read-only commands. Use full absolute paths.`

function ensureEnabled(): void {
  if (!getSettings().automation.enabled) throw new Error('Automation is switched off. Turn it on at the top of the Automation screen.')
}

/** Asks the model for steps. Nothing is executed here. */
export async function draftSteps(task: string): Promise<AutomationStep[]> {
  ensureEnabled()
  const text = task.trim().slice(0, 2000)
  if (!text) throw new Error('Describe what you want done')
  const grants = getSettings().files.grants
  drafting?.abort()
  drafting = new AbortController()
  try {
    const plan = await planRoute()
    const result = await routeChat(
      plan,
      [
        { role: 'system', content: PLANNER_PROMPT(grants) },
        { role: 'user', content: text },
      ],
      () => undefined,
      drafting.signal,
      { format: STEPS_SCHEMA },
    )
    const steps = parseSteps(result.content, randomUUID).map((s) => ({
      ...s,
      cwd: s.type === 'run_command' ? (s.cwd && grantFor(s.cwd, grants) ? s.cwd : grants[0]) : s.cwd,
    }))
    if (steps.length === 0) {
      logActivity('automation', `No usable steps; the model replied: ${result.content.slice(0, 300)}`)
      throw new Error('The model did not propose any usable steps. Try describing the task more concretely.')
    }
    for (const s of steps) s.blocked = checkStep(s)
    logActivity('automation', `Drafted ${steps.length} steps for: ${text.slice(0, 200)}`)
    return steps
  } finally {
    drafting = null
  }
}

/** Why Amber refuses a step, or null. Static checks only; paths are re-resolved when it runs. */
export function checkStep(step: AutomationStep): string | null {
  const grants = getSettings().files.grants
  const roots = sensitiveRoots()
  const pathProblem = (p: string | undefined): string | null => {
    if (!p) return 'no path given'
    const reason = sensitiveReason(p, roots)
    if (reason) return `protected location: ${reason}`
    return grantFor(p, grants) ? null : 'outside the folders you granted'
  }
  switch (step.type) {
    case 'run_command': {
      if (!step.command?.trim()) return 'empty command'
      const blocked = commandBlockedReason(step.command)
      if (blocked) return `this command ${blocked}`
      if (!step.cwd) return 'no granted folder to run in'
      return pathProblem(step.cwd)
    }
    case 'open_url':
      return step.url && /^https?:\/\/[^\s]+$/i.test(step.url) ? null : 'only http and https links can be opened'
    case 'open_path':
    case 'write_file':
      return pathProblem(step.path)
    case 'notify':
      return step.message ? null : 'no message'
    default:
      return 'unknown step type'
  }
}

function runPowerShell(command: string, cwd: string): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      cwd,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    })
    running.add(child)
    let output = ''
    const add = (d: Buffer): void => {
      if (output.length < 64_000) output += d.toString()
    }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    const timer = setTimeout(() => killTree(child), 120_000)
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      running.delete(child)
      const note = stopped.has(child) || signal || code === null ? '\n[stopped]' : code !== 0 ? `\n[exit code ${code}]` : ''
      resolve({ ok: code === 0, output: (output.trim() + note).trim() || '(no output)' })
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      running.delete(child)
      resolve({ ok: false, output: error.message })
    })
  })
}

function killTree(child: ChildProcess): void {
  stopped.add(child)
  if (child.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined)
}

/** Runs one step you approved. The step may have been edited by you; it is checked again. */
export async function runStep(step: AutomationStep): Promise<StepResult> {
  ensureEnabled()
  const started = Date.now()
  const blocked = checkStep(step)
  if (blocked) throw new Error(`Refused: ${blocked}`)
  const done = (ok: boolean, output: string): StepResult => {
    logActivity('automation', `${ok ? 'Ran' : 'Failed'} ${step.type}: ${(step.command ?? step.url ?? step.path ?? step.message ?? '').slice(0, 300)}`)
    return { ok, output, durationMs: Date.now() - started }
  }
  switch (step.type) {
    case 'run_command': {
      const cwd = await resolveGranted(step.cwd!)
      const result = await runPowerShell(step.command!, cwd)
      return done(result.ok, result.output)
    }
    case 'open_url':
      await shell.openExternal(step.url!)
      return done(true, `Opened ${step.url}`)
    case 'open_path': {
      const target = await resolveGranted(step.path!)
      const error = await shell.openPath(target)
      return done(!error, error || `Opened ${target}`)
    }
    case 'write_file': {
      const target = await resolveGranted(step.path!, { forNewFile: true })
      try {
        // 'wx': never overwrite an existing file.
        await writeFile(target, step.content ?? '', { encoding: 'utf8', flag: 'wx' })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${target} already exists; Amber does not overwrite files`)
        throw error
      }
      return done(true, `Created ${target}`)
    }
    case 'notify':
      if (canNotify()) new Notification({ title: 'Amber', body: step.message! }).show()
      return done(true, 'Notification shown')
  }
}

/** Emergency stop: cancel drafting and kill every running command's process tree. */
export function emergencyStopAutomation(): void {
  drafting?.abort()
  for (const child of running) killTree(child)
  logActivity('automation', `Emergency stop (${running.size} running)`)
}
