import { watch, type FSWatcher } from 'node:fs'
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { shell } from 'electron'
import type { KnownVault, NoteHit, SourceRef, VaultStatus } from '@shared/types'
import { ftsQuery } from '../chat/text'
import { emit } from '../events'
import { getDb, logActivity } from '../storage/db'
import { getSettings, updateSettings } from '../storage/settings'
import { isExcluded, parseNote, safeNoteName } from './chunk'

let indexing = false
let pendingReindex = false
let lastIndexedAt: number | null = null
let lastError: string | null = null
let watcher: FSWatcher | null = null
let watchTimer: NodeJS.Timeout | null = null

const vaultPath = (): string | null => getSettings().obsidian.vaultPath
const vaultName = (path: string): string => basename(path)

/** Obsidian's own vault list (undocumented format, read-only). Only used to offer choices. */
export async function knownVaults(): Promise<KnownVault[]> {
  try {
    const file = join(process.env.APPDATA ?? '', 'obsidian', 'obsidian.json')
    const json = JSON.parse(await readFile(file, 'utf8')) as { vaults?: Record<string, { path?: string }> }
    return Object.values(json.vaults ?? {})
      .map((v) => v.path)
      .filter((p): p is string => typeof p === 'string')
      .map((path) => ({ path, name: vaultName(path) }))
  } catch {
    return []
  }
}

export function vaultStatus(): VaultStatus {
  const path = vaultPath()
  let notes = 0
  let chunks = 0
  try {
    notes = (getDb().prepare('SELECT COUNT(*) AS n FROM obsidian_notes').get() as { n: number }).n
    chunks = (getDb().prepare('SELECT COUNT(*) AS n FROM obsidian_chunks').get() as { n: number }).n
  } catch {
    // Database unavailable: the counts stay 0 and the error shows elsewhere.
  }
  return {
    connected: path !== null,
    path,
    name: path ? vaultName(path) : null,
    notes,
    chunks,
    indexing,
    lastIndexedAt,
    error: lastError,
  }
}

const pushStatus = (): void => emit({ type: 'obsidian:index', status: vaultStatus() })

/** Resolves a vault-relative path and refuses anything that would leave the vault. */
function inVault(root: string, relativePath: string): string {
  const full = resolve(root, relativePath)
  const rootWithSep = resolve(root) + sep
  if (!full.startsWith(rootWithSep)) throw new Error('That path is outside the vault')
  return full
}

async function walk(root: string, exclusions: string[]): Promise<string[]> {
  const out: string[] = []
  const visit = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      const rel = relative(root, full)
      if (isExcluded(rel, exclusions)) continue
      if (entry.isDirectory()) await visit(full)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(rel)
    }
  }
  await visit(root)
  return out
}

function clearIndexTables(): void {
  const db = getDb()
  db.exec('DELETE FROM obsidian_chunks; DELETE FROM obsidian_notes; DELETE FROM obsidian_fts;')
}

/** Incremental: only notes whose modification time changed are re-read. */
export async function indexVault(): Promise<VaultStatus> {
  const root = vaultPath()
  if (!root) return vaultStatus()
  if (indexing) {
    pendingReindex = true
    return vaultStatus()
  }
  indexing = true
  lastError = null
  pushStatus()
  try {
    const db = getDb()
    const files = await walk(root, getSettings().obsidian.exclusions)
    const known = new Map(
      (db.prepare('SELECT path, mtime FROM obsidian_notes').all() as { path: string; mtime: number }[]).map((r) => [r.path, r.mtime]),
    )
    const seen = new Set<string>()
    const deleteChunks = db.prepare('SELECT id FROM obsidian_chunks WHERE path = ?')
    const deleteFts = db.prepare('DELETE FROM obsidian_fts WHERE rowid = ?')
    const removeChunks = db.prepare('DELETE FROM obsidian_chunks WHERE path = ?')
    const removeNote = db.prepare('DELETE FROM obsidian_notes WHERE path = ?')
    const upsertNote = db.prepare(
      'INSERT INTO obsidian_notes (path, title, mtime) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET title = excluded.title, mtime = excluded.mtime',
    )
    const insertChunk = db.prepare('INSERT INTO obsidian_chunks (path, heading, content) VALUES (?, ?, ?)')
    const insertFts = db.prepare('INSERT INTO obsidian_fts (rowid, title, heading, content) VALUES (?, ?, ?, ?)')
    const dropNote = (path: string): void => {
      for (const { id } of deleteChunks.all(path) as { id: number }[]) deleteFts.run(id)
      removeChunks.run(path)
    }

    let changed = 0
    for (const rel of files) {
      const key = rel.replace(/\\/g, '/')
      seen.add(key)
      let mtime: number
      try {
        mtime = Math.floor((await stat(join(root, rel))).mtimeMs)
      } catch {
        continue
      }
      if (known.get(key) === mtime) continue
      const text = await readFile(join(root, rel), 'utf8')
      const note = parseNote(basename(rel), text)
      db.exec('BEGIN')
      try {
        dropNote(key)
        upsertNote.run(key, note.title, mtime)
        for (const chunk of note.chunks) {
          const id = Number(insertChunk.run(key, chunk.heading, chunk.content).lastInsertRowid)
          insertFts.run(id, note.title, chunk.heading ?? '', chunk.content)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      changed += 1
      if (changed % 50 === 0) pushStatus()
    }
    for (const path of known.keys()) {
      if (!seen.has(path)) {
        dropNote(path)
        removeNote.run(path)
      }
    }
    lastIndexedAt = Date.now()
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  } finally {
    indexing = false
  }
  pushStatus()
  if (pendingReindex) {
    pendingReindex = false
    return indexVault()
  }
  return vaultStatus()
}

function startWatcher(root: string): void {
  stopWatcher()
  try {
    watcher = watch(root, { recursive: true }, (_event, file) => {
      if (!file || !String(file).toLowerCase().endsWith('.md')) return
      if (watchTimer) clearTimeout(watchTimer)
      watchTimer = setTimeout(() => void indexVault(), 1500)
    })
    watcher.on('error', () => stopWatcher())
  } catch {
    watcher = null
  }
}

export function stopWatcher(): void {
  watcher?.close()
  watcher = null
  if (watchTimer) clearTimeout(watchTimer)
  watchTimer = null
}

export async function setVault(path: string | null): Promise<VaultStatus> {
  if (path !== null) {
    const info = await stat(path).catch(() => null)
    if (!info?.isDirectory()) throw new Error('That folder does not exist')
  }
  stopWatcher()
  clearIndexTables()
  lastIndexedAt = null
  updateSettings({ obsidian: { vaultPath: path } })
  logActivity('obsidian', path ? `Connected vault ${path}` : 'Disconnected vault')
  if (!path) {
    pushStatus()
    return vaultStatus()
  }
  startWatcher(path)
  void indexVault()
  return vaultStatus()
}

/** Called at start-up: re-attach the watcher and catch up on edits made while Amber was closed. */
export function resumeVault(): void {
  const root = vaultPath()
  if (!root) return
  startWatcher(root)
  void indexVault()
}

export function clearIndex(): VaultStatus {
  clearIndexTables()
  lastIndexedAt = null
  pushStatus()
  return vaultStatus()
}

export function searchNotes(query: string, limit = 8): NoteHit[] {
  const q = ftsQuery(query)
  if (!q) return []
  try {
    return (
      getDb()
        .prepare(
          `SELECT c.path AS path, f.title AS title, c.heading AS heading,
                  snippet(obsidian_fts, 2, '[', ']', '…', 24) AS snippet
           FROM obsidian_fts f JOIN obsidian_chunks c ON c.id = f.rowid
           WHERE obsidian_fts MATCH ? ORDER BY bm25(obsidian_fts, 5.0, 2.0, 1.0) LIMIT ?`,
        )
        .all(q, limit) as { path: string; title: string; heading: string | null; snippet: string }[]
    ).map((r) => ({ ...r, heading: r.heading || null }))
  } catch {
    return []
  }
}

export interface RetrievedChunk extends SourceRef {
  content: string
}

/** The best chunks for a chat message, at most one per heading, for the prompt. */
export function retrieveForChat(text: string, limit = 5): RetrievedChunk[] {
  const root = vaultPath()
  const q = ftsQuery(text)
  if (!root || !q) return []
  try {
    const rows = getDb()
      .prepare(
        `SELECT c.path AS path, f.title AS title, c.heading AS heading, c.content AS content
         FROM obsidian_fts f JOIN obsidian_chunks c ON c.id = f.rowid
         WHERE obsidian_fts MATCH ? ORDER BY bm25(obsidian_fts, 5.0, 2.0, 1.0) LIMIT ?`,
      )
      .all(q, limit * 2) as { path: string; title: string; heading: string | null; content: string }[]
    const seen = new Set<string>()
    const out: RetrievedChunk[] = []
    for (const r of rows) {
      const key = `${r.path}#${r.heading ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ path: r.path, title: r.title, heading: r.heading || null, vault: vaultName(root), content: r.content.slice(0, 1200) })
      if (out.length >= limit) break
    }
    return out
  } catch {
    return []
  }
}

export function obsidianUri(relativePath: string): string {
  const root = vaultPath()
  if (!root) throw new Error('No vault is connected')
  inVault(root, relativePath)
  return `obsidian://open?vault=${encodeURIComponent(vaultName(root))}&file=${encodeURIComponent(relativePath.replace(/\\/g, '/'))}`
}

export async function openNote(relativePath: string): Promise<void> {
  await shell.openExternal(obsidianUri(relativePath))
}

/** New notes go into a Amber folder inside the vault. Existing files are never overwritten. */
export async function createNote(title: string, body: string): Promise<string> {
  const root = vaultPath()
  if (!root) throw new Error('Connect an Obsidian vault first')
  if (getSettings().obsidian.readOnly) throw new Error('The vault is read-only in Amber (Obsidian screen)')
  const folder = inVault(root, 'Amber')
  await mkdir(folder, { recursive: true })
  const name = safeNoteName(title)
  let rel = `Amber/${name}.md`
  for (let i = 2; await stat(inVault(root, rel)).catch(() => null); i++) rel = `Amber/${name} ${i}.md`
  await writeFile(inVault(root, rel), body, { encoding: 'utf8', flag: 'wx' })
  logActivity('obsidian', `Created note ${rel}`)
  void indexVault()
  return rel
}

/** Appends to today's daily note, using the Daily notes plugin's folder when it is set. */
export async function appendDaily(text: string): Promise<void> {
  const root = vaultPath()
  if (!root) throw new Error('Connect an Obsidian vault first')
  if (getSettings().obsidian.readOnly) throw new Error('The vault is read-only in Amber (Obsidian screen)')
  let folder = ''
  let format = 'YYYY-MM-DD'
  try {
    const cfg = JSON.parse(await readFile(join(root, '.obsidian', 'daily-notes.json'), 'utf8')) as { folder?: string; format?: string }
    folder = (cfg.folder ?? '').replace(/^\/+|\/+$/g, '')
    format = cfg.format || format
  } catch {
    // Plugin defaults: vault root, YYYY-MM-DD.
  }
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  if (format !== 'YYYY-MM-DD') {
    // A custom date format: let Obsidian's documented daily action work it out.
    await shell.openExternal(
      `obsidian://daily?vault=${encodeURIComponent(vaultName(root))}&content=${encodeURIComponent(`\n${text}`)}&append=true`,
    )
    return
  }
  const rel = folder ? `${folder}/${date}.md` : `${date}.md`
  const full = inVault(root, rel)
  await mkdir(resolve(full, '..'), { recursive: true })
  await appendFile(full, `\n${text.trim()}\n`, 'utf8')
  logActivity('obsidian', `Appended to daily note ${rel}`)
  void indexVault()
}
