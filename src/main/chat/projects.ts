import { randomUUID } from 'node:crypto'
import type { Conversation, DocumentInput, Project } from '@shared/types'
import { getDb, logActivity } from '../storage/db'
import { CONVERSATION_SELECT, conversationsFrom } from './chatList'
import { projectDocuments, removeDocument, saveDocument, validateDocument } from './documents'

// Projects group chats that share instructions and documents, like a folder with a brief.

interface Row {
  id: string
  name: string
  instructions: string
  created_at: number
  updated_at: number
  conversation_count: number
}

const SELECT = `SELECT p.*, (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id) AS conversation_count FROM projects p`

const toProject = (r: Row): Project => ({
  id: r.id,
  name: r.name,
  instructions: r.instructions,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  conversationCount: r.conversation_count,
  documents: projectDocuments(r.id),
})

const cleanName = (name: string): string => {
  const clean = String(name).replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!clean) throw new Error('Give the project a name')
  return clean
}

export function listProjects(): Project[] {
  return (getDb().prepare(`${SELECT} ORDER BY p.updated_at DESC`).all() as unknown as Row[]).map(toProject)
}

export function getProject(id: string): Project | null {
  const row = getDb().prepare(`${SELECT} WHERE p.id = ?`).get(id) as unknown as Row | undefined
  return row ? toProject(row) : null
}

function mustGet(id: string): Project {
  const project = getProject(id)
  if (!project) throw new Error('That project no longer exists')
  return project
}

export function createProject(name: string): Project {
  const id = randomUUID()
  const now = Date.now()
  getDb().prepare('INSERT INTO projects (id, name, instructions, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, cleanName(name), '', now, now)
  logActivity('projects', `Created project ${name}`)
  return mustGet(id)
}

export function updateProject(id: string, patch: { name?: string; instructions?: string }): Project {
  const current = mustGet(id)
  getDb()
    .prepare('UPDATE projects SET name = ?, instructions = ?, updated_at = ? WHERE id = ?')
    .run(
      patch.name !== undefined ? cleanName(patch.name) : current.name,
      patch.instructions !== undefined ? String(patch.instructions).slice(0, 6000) : current.instructions,
      Date.now(),
      id,
    )
  return mustGet(id)
}

/** Deletes the project and its documents. Its chats are kept, just no longer in a project. */
export function removeProject(id: string): void {
  const db = getDb()
  db.prepare('UPDATE conversations SET project_id = NULL WHERE project_id = ?').run(id)
  db.prepare('DELETE FROM documents WHERE project_id = ?').run(id)
  db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  logActivity('projects', `Deleted project ${id}`)
}

export function addProjectDocument(id: string, input: unknown): Project {
  mustGet(id)
  const doc: DocumentInput = validateDocument(input)
  saveDocument(doc, { projectId: id })
  getDb().prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(Date.now(), id)
  return mustGet(id)
}

export function removeProjectDocument(id: string, documentId: string): Project {
  const owned = getDb().prepare('SELECT 1 FROM documents WHERE id = ? AND project_id = ?').get(documentId, id)
  if (owned) removeDocument(documentId)
  return mustGet(id)
}

export function projectConversations(id: string): Conversation[] {
  return conversationsFrom(getDb().prepare(`${CONVERSATION_SELECT} WHERE c.project_id = ? ORDER BY c.updated_at DESC`).all(id))
}
