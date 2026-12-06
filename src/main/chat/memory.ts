import type { Memory, MemoryCategory } from '@shared/types'
import { getDb } from '../storage/db'
import { ftsQuery } from './text'

interface Row {
  id: number
  text: string
  category: MemoryCategory
  pinned: number
  source_conversation_id: string | null
  created_at: number
  updated_at: number
}

const toMemory = (r: Row): Memory => ({
  id: r.id,
  text: r.text,
  category: r.category,
  pinned: r.pinned === 1,
  sourceConversationId: r.source_conversation_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const CATEGORIES: MemoryCategory[] = ['profile', 'preference', 'project', 'fact']
const cleanCategory = (c: unknown): MemoryCategory =>
  CATEGORIES.includes(c as MemoryCategory) ? (c as MemoryCategory) : 'fact'

export function listMemories(): Memory[] {
  return (getDb().prepare('SELECT * FROM memories ORDER BY pinned DESC, updated_at DESC').all() as unknown as Row[]).map(toMemory)
}

export function getMemory(id: number): Memory | null {
  const row = getDb().prepare('SELECT * FROM memories WHERE id = ?').get(id) as unknown as Row | undefined
  return row ? toMemory(row) : null
}

export function addMemory(text: string, category: MemoryCategory, sourceConversationId: string | null = null): Memory {
  const clean = text.trim().slice(0, 1000)
  if (!clean) throw new Error('A memory needs some text')
  const now = Date.now()
  const result = getDb()
    .prepare('INSERT INTO memories (text, category, pinned, source_conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(clean, cleanCategory(category), category === 'profile' ? 1 : 0, sourceConversationId, now, now)
  return getMemory(Number(result.lastInsertRowid))!
}

export function updateMemory(id: number, patch: { text?: string; category?: MemoryCategory; pinned?: boolean }): Memory {
  const existing = getMemory(id)
  if (!existing) throw new Error('That memory no longer exists')
  const text = patch.text !== undefined ? patch.text.trim().slice(0, 1000) : existing.text
  if (!text) throw new Error('A memory needs some text')
  getDb()
    .prepare('UPDATE memories SET text = ?, category = ?, pinned = ?, updated_at = ? WHERE id = ?')
    .run(
      text,
      patch.category !== undefined ? cleanCategory(patch.category) : existing.category,
      (patch.pinned ?? existing.pinned) ? 1 : 0,
      Date.now(),
      id,
    )
  return getMemory(id)!
}

export function removeMemory(id: number): void {
  getDb().prepare('DELETE FROM memories WHERE id = ?').run(id)
}

export function removeAllMemories(): void {
  getDb().exec('DELETE FROM memories')
}

/** Pinned memories always, plus the best full-text matches, capped to protect small context windows. */
export function relevantMemories(text: string, limit = 8): Memory[] {
  const db = getDb()
  const pinned = (db.prepare('SELECT * FROM memories WHERE pinned = 1 ORDER BY updated_at DESC LIMIT ?').all(limit) as unknown as Row[]).map(toMemory)
  const query = ftsQuery(text)
  if (!query || pinned.length >= limit) return pinned
  let matched: Memory[] = []
  try {
    matched = (
      db
        .prepare(
          `SELECT m.* FROM memories_fts f JOIN memories m ON m.id = f.rowid
           WHERE memories_fts MATCH ? AND m.pinned = 0 ORDER BY bm25(memories_fts) LIMIT ?`,
        )
        .all(query, limit - pinned.length) as unknown as Row[]
    ).map(toMemory)
  } catch {
    matched = []
  }
  return [...pinned, ...matched]
}

/**
 * Explicit cues only ("remember that…", "please remember…"): Amber never turns every sentence
 * into a memory. Returns the statement to store, or null.
 */
export function explicitMemoryCue(message: string): { text: string; category: MemoryCategory } | null {
  const m = message.trim().match(/^(?:please\s+)?remember(?:\s+that)?[:,]?\s+(.{3,500})$/is)
  if (!m) return null
  const text = m[1].trim().replace(/[.!]+$/, '')
  const category: MemoryCategory = /^(i|my)\s+(prefer|like|love|hate|dislike|want)\b/i.test(text)
    ? 'preference'
    : /\bproject\b/i.test(text)
      ? 'project'
      : /^(my name|i am|i'm|i live|i work)\b/i.test(text)
        ? 'profile'
        : 'fact'
  return { text, category }
}
