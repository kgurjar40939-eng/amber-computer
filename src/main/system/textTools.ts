// Pure helpers for the file assistant and automation, unit tested in tests/permissions.test.ts.
import type { AutomationStep, AutomationStepType } from '@shared/types'

export const TEXT_EXTENSIONS = new Set(
  (
    '.txt .md .markdown .csv .tsv .json .jsonl .log .ini .cfg .conf .yaml .yml .toml .xml .html .htm .css .scss ' +
    '.js .mjs .cjs .ts .tsx .jsx .py .java .kt .c .h .cpp .hpp .cs .go .rs .rb .php .swift .lua .r .sql .sh .ps1 .bat .cmd .vue .svelte'
  ).split(' '),
)

/** Splits text on paragraph boundaries into pieces of at most `max` characters. */
export function splitForSummary(text: string, max: number): string[] {
  const pieces: string[] = []
  let current = ''
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length + 2 > max) {
      pieces.push(current)
      current = ''
    }
    if (paragraph.length > max) {
      for (let i = 0; i < paragraph.length; i += max) pieces.push(paragraph.slice(i, i + max))
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph
    }
  }
  if (current.trim()) pieces.push(current)
  return pieces
}

const STEP_TYPES: AutomationStepType[] = ['run_command', 'open_url', 'open_path', 'write_file', 'notify']

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() && v.length <= max ? v : undefined)

/**
 * Small models sometimes wrap a whole command in an extra pair of quotes, which PowerShell
 * would then just print. Removed only when the same quote also appears inside.
 */
export function unwrapCommand(command: string): string {
  const trimmed = command.trim()
  const m = trimmed.match(/^(['"])([\s\S]*)\1$/)
  return m && m[2].includes(m[1]) ? m[2].trim() : trimmed
}

/**
 * Reads the planner's reply: a JSON array of steps, possibly inside a ```json fence or with
 * chatter around it. Unknown step types and malformed steps are dropped, never guessed at.
 */
export function parseSteps(reply: string, newId: () => string): AutomationStep[] {
  const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const candidate = (fenced ?? reply).trim()
  let parsed: unknown
  try {
    // Structured output: {"steps": [...]} (or a bare array).
    parsed = JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('[')
    const end = candidate.lastIndexOf(']')
    if (start < 0 || end <= start) return []
    try {
      parsed = JSON.parse(candidate.slice(start, end + 1))
    } catch {
      return []
    }
  }
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) parsed = (parsed as { steps?: unknown }).steps
  if (!Array.isArray(parsed)) return []
  const steps: AutomationStep[] = []
  for (const raw of parsed.slice(0, 12)) {
    if (typeof raw !== 'object' || raw === null) continue
    const r = raw as Record<string, unknown>
    const type = r.type as AutomationStepType
    if (!STEP_TYPES.includes(type)) continue
    const step: AutomationStep = { id: newId(), type, why: str(r.why, 500) ?? '', blocked: null }
    if (type === 'run_command') {
      const command = str(r.command, 4000)
      step.command = command ? unwrapCommand(command) : undefined
      step.cwd = str(r.cwd, 1000)
      if (!step.command) continue
    } else if (type === 'open_url') {
      step.url = str(r.url, 2000)
      if (!step.url) continue
    } else if (type === 'open_path' || type === 'write_file') {
      step.path = str(r.path, 1000)
      if (!step.path) continue
      if (type === 'write_file') step.content = typeof r.content === 'string' ? r.content.slice(0, 1_000_000) : ''
    } else if (type === 'notify') {
      step.message = str(r.message, 300)
      if (!step.message) continue
    }
    steps.push(step)
  }
  return steps
}
