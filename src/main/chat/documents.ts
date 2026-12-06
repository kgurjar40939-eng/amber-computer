import { randomUUID } from 'node:crypto'
import { isDocumentKind, MAX_DOCUMENT_SECTIONS, MAX_DOCUMENT_TEXT_CHARS, sanitizeDocumentName, sanitizeLocation, type DocumentKind } from '@shared/documents'
import type { DocumentInput, DocumentSection, ProjectDocument } from '@shared/types'
import { getDb } from '../storage/db'
import { chunkSection, type Chunk } from './retrieval'

// Documents attached to a conversation or a project. They are read on this PC; only their text
// and the location of each part (page, slide, sheet rows…) is stored, never the file itself.

export interface StoredDocument {
  id: string
  name: string
  kind: DocumentKind
  unitCount: number
  sections: DocumentSection[]
}

/** Checks a document sent by the window: known type, safe name, sane sizes. */
export function validateDocument(input: unknown): DocumentInput {
  if (typeof input !== 'object' || input === null) throw new Error('Bad document')
  const raw = input as Record<string, unknown>
  const name = sanitizeDocumentName(raw.name)
  if (!name) throw new Error('A document needs a name')
  if (!isDocumentKind(raw.kind)) throw new Error(`${name}: unsupported document type`)
  if (!Array.isArray(raw.sections) || raw.sections.length === 0) throw new Error(`${name}: no readable text`)
  if (raw.sections.length > MAX_DOCUMENT_SECTIONS) throw new Error(`${name} is too large`)
  let total = 0
  const sections: DocumentSection[] = []
  for (const s of raw.sections) {
    const section = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>
    const text = typeof section.text === 'string' ? section.text : ''
    const location = sanitizeLocation(section.location) ?? `part ${sections.length + 1}`
    const page = typeof section.page === 'number' && Number.isFinite(section.page) ? Math.floor(section.page) : sections.length + 1
    total += text.length
    if (total > MAX_DOCUMENT_TEXT_CHARS) throw new Error(`${name} is too large`)
    if (text.trim()) sections.push({ page, location, text })
  }
  if (sections.length === 0) throw new Error(`${name}: no readable text`)
  const unitCount = typeof raw.unitCount === 'number' && Number.isFinite(raw.unitCount) ? Math.max(1, Math.floor(raw.unitCount)) : sections.length
  return { name, kind: raw.kind, unitCount, sections }
}

export function saveDocument(doc: DocumentInput, owner: { conversationId?: string; projectId?: string }): string {
  const id = randomUUID()
  getDb()
    .prepare('INSERT INTO documents (id, conversation_id, project_id, name, kind, unit_count, sections, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, owner.conversationId ?? null, owner.projectId ?? null, doc.name, doc.kind, doc.unitCount, JSON.stringify(doc.sections), Date.now())
  return id
}

interface Row {
  id: string
  name: string
  kind: DocumentKind
  unit_count: number
  sections: string
  created_at: number
}

const toStored = (r: Row): StoredDocument => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  unitCount: r.unit_count,
  sections: (() => {
    try {
      return JSON.parse(r.sections) as DocumentSection[]
    } catch {
      return []
    }
  })(),
})

/** The documents a reply can draw on: the conversation's own, then its project's. */
export function documentsFor(conversationId: string, projectId: string | null): StoredDocument[] {
  const db = getDb()
  const own = db.prepare('SELECT * FROM documents WHERE conversation_id = ? ORDER BY created_at').all(conversationId) as unknown as Row[]
  const shared = projectId ? (db.prepare('SELECT * FROM documents WHERE project_id = ? ORDER BY created_at').all(projectId) as unknown as Row[]) : []
  return [...own, ...shared].map(toStored)
}

export function projectDocuments(projectId: string): ProjectDocument[] {
  return (
    getDb().prepare('SELECT id, name, kind, unit_count, created_at FROM documents WHERE project_id = ? ORDER BY created_at').all(projectId) as unknown as Row[]
  ).map((r) => ({ id: r.id, name: r.name, kind: r.kind, unitCount: r.unit_count, createdAt: r.created_at }))
}

export function removeDocument(id: string): void {
  getDb().prepare('DELETE FROM documents WHERE id = ?').run(id)
}

/** Section-bounded passages for search, each knowing its document and location. */
export function chunksFor(docs: StoredDocument[]): Chunk[] {
  const chunks: Chunk[] = []
  for (const doc of docs) {
    for (const section of doc.sections) {
      for (const text of chunkSection(section.text)) {
        chunks.push({ documentId: doc.id, documentName: doc.name, page: section.page, location: section.location, text })
      }
    }
  }
  return chunks
}
