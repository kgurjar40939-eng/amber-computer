import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { decodeText, parseDelimited } from '../shared/documentReader'

// The project folder (sample-project/ by default): its CSV files, mailbox, outbox, drafts and the
// simulated clock. Paths given to tools are relative to the project folder, with forward slashes.
// The agent never sees events/ (what happens on later days) or the state file.

export interface CsvRow {
  /** Line number in the file; the header is row 1, so the first data row is row 2. */
  row: number
  values: Record<string, string>
}

export interface Email {
  id: string
  date: string
  from: string
  to: string
  subject: string
  body: string
  attachments: string[]
  /** Where the message is stored, relative to the project. */
  file: string
}

/** One-off state for simulated events, e.g. a tool that must fail once. */
interface ProjectState {
  fail_once: Record<string, string>
}

const HIDDEN = new Set(['events', '.amber-state.json', '.gitkeep'])
const csvCell = (c: string): string => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)

export class Project {
  readonly root: string

  constructor(root: string) {
    this.root = resolve(root)
  }

  /** Absolute path for a project-relative path. Refuses paths outside the project or hidden ones. */
  resolve(path: string): string {
    const clean = path.replace(/\\/g, '/').replace(/^\.?\//, '')
    const full = resolve(this.root, clean)
    const rel = relative(this.root, full)
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`${path} is outside the project folder`)
    if (HIDDEN.has(rel.split(/[\\/]/)[0] ?? '')) throw new Error(`${path} is not available`)
    // A link inside the project must not lead outside it.
    if (existsSync(full)) {
      const real = relative(realpathSync(this.root), realpathSync(full))
      if (real.startsWith('..') || isAbsolute(real)) throw new Error(`${path} points outside the project folder`)
    }
    return full
  }

  /** Project-relative path with forward slashes. */
  rel(full: string): string {
    return relative(this.root, full).replace(/\\/g, '/')
  }

  exists(path: string): boolean {
    try {
      return existsSync(this.resolve(path))
    } catch {
      return false
    }
  }

  /** Every file the agent may see, with its size. */
  listFiles(folder = ''): { path: string; bytes: number }[] {
    const start = folder ? this.resolve(folder) : this.root
    const out: { path: string; bytes: number }[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (HIDDEN.has(entry.name) || entry.name.startsWith('.')) continue
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else out.push({ path: this.rel(full), bytes: statSync(full).size })
      }
    }
    if (existsSync(start)) walk(start)
    return out.sort((a, b) => a.path.localeCompare(b.path))
  }

  // The simulated clock ---------------------------------------------------------------------

  today(): { today: string; day: number } {
    return JSON.parse(readFileSync(join(this.root, 'clock.json'), 'utf8')) as { today: string; day: number }
  }

  setClock(today: string, day: number): void {
    this.writeText('clock.json', JSON.stringify({ today, day }, null, 2) + '\n')
  }

  // CSV files ---------------------------------------------------------------------------------

  readCsv(path: string): { header: string[]; rows: CsvRow[] } {
    const text = decodeText(new Uint8Array(readFileSync(this.resolve(path))))
    const [header = [], ...lines] = parseDelimited(text, ',')
    const rows = lines
      .map((cells, i) => ({ row: i + 2, values: Object.fromEntries(header.map((h, c) => [h, cells[c] ?? ''])) }))
      .filter((r) => Object.values(r.values).some((v) => v.trim()))
    return { header, rows }
  }

  /** The exact text of one line of a file, used as a quote (CSV row numbers are line numbers). */
  rawLine(path: string, line: number): string {
    const lines = readFileSync(this.resolve(path), 'utf8').replace(/\r\n?/g, '\n').split('\n')
    return lines[line - 1] ?? ''
  }

  writeCsv(path: string, header: string[], rows: CsvRow[]): void {
    const lines = [header, ...rows.map((r) => header.map((h) => r.values[h] ?? ''))].map((cells) => cells.map(csvCell).join(','))
    this.writeText(path, lines.join('\n') + '\n')
  }

  // Mailbox -----------------------------------------------------------------------------------

  /** Messages in inbox/ (or another mail folder), oldest first. */
  messages(folder: 'inbox' | 'outbox' | 'drafts' = 'inbox'): Email[] {
    const dir = this.resolve(folder)
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => ({ ...(JSON.parse(readFileSync(join(dir, n), 'utf8')) as Omit<Email, 'file'>), file: `${folder}/${n}` }))
      .map((m) => ({ ...m, attachments: m.attachments ?? [] }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  }

  /** Writes a JSON file into a folder of the project (outbox/, drafts/). */
  writeJson(path: string, value: unknown): void {
    this.writeText(path, JSON.stringify(value, null, 2) + '\n')
  }

  /** Writes atomically (temp file, then rename), so a crash never leaves half a file. */
  writeText(path: string, text: string): void {
    const full = this.resolve(path)
    mkdirSync(resolve(full, '..'), { recursive: true })
    writeFileSync(`${full}.tmp`, text)
    renameSync(`${full}.tmp`, full)
  }

  // Simulated events --------------------------------------------------------------------------

  private stateFile(): string {
    return join(this.root, '.amber-state.json')
  }

  state(): ProjectState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), 'utf8')) as ProjectState
    } catch {
      return { fail_once: {} }
    }
  }

  setState(state: ProjectState): void {
    writeFileSync(this.stateFile(), JSON.stringify(state, null, 2))
  }

  /** The events file for a simulated day, read by advanceDay only (never shown to the agent). */
  eventsFor(day: number): unknown[] {
    const file = join(this.root, 'events', `day-${String(day).padStart(2, '0')}.json`)
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as unknown[]) : []
  }
}
