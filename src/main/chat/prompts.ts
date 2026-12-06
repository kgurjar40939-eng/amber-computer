import { randomUUID } from 'node:crypto'
import type { SavedPrompt } from '@shared/types'
import { getDb } from '../storage/db'

// Saved prompts for the "/" menu in the message box. Created and edited on the Agents page.

const SELECT = 'SELECT id, title, text, created_at AS createdAt, updated_at AS updatedAt FROM prompts'
const MAX_TITLE = 80
const MAX_TEXT = 4000

function cleanTitle(title: string): string {
  const clean = String(title).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
  if (!clean) throw new Error('Give the prompt a name')
  return clean
}

function cleanText(text: string): string {
  const clean = String(text).trim().slice(0, MAX_TEXT)
  if (!clean) throw new Error('The prompt cannot be empty')
  return clean
}

/** Oldest first, so the starters keep their order and new prompts go at the end. */
export function listPrompts(): SavedPrompt[] {
  return getDb().prepare(`${SELECT} ORDER BY created_at, rowid`).all() as unknown as SavedPrompt[]
}

function getPrompt(id: string): SavedPrompt {
  const prompt = getDb().prepare(`${SELECT} WHERE id = ?`).get(id) as unknown as SavedPrompt | undefined
  if (!prompt) throw new Error('That prompt no longer exists')
  return prompt
}

export function addPrompt(title: string, text: string): SavedPrompt {
  const id = randomUUID()
  const now = Date.now()
  getDb().prepare('INSERT INTO prompts (id, title, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, cleanTitle(title), cleanText(text), now, now)
  return getPrompt(id)
}

export function updatePrompt(id: string, patch: { title?: string; text?: string }): SavedPrompt {
  const current = getPrompt(id)
  const title = patch.title === undefined ? current.title : cleanTitle(patch.title)
  const text = patch.text === undefined ? current.text : cleanText(patch.text)
  getDb().prepare('UPDATE prompts SET title = ?, text = ?, updated_at = ? WHERE id = ?').run(title, text, Date.now(), id)
  return getPrompt(id)
}

export function removePrompt(id: string): void {
  getDb().prepare('DELETE FROM prompts WHERE id = ?').run(id)
}
