import type { ChatMessage, ChatTarget, Conversation, SourceRef } from '@shared/types'
import { getDb } from '../storage/db'
import { versionsOf, type BranchNode } from './branches'
import { CONVERSATION_SELECT, conversationsFrom } from './chatList'
import { imageIdsFor } from './images'
import {
  addTemporaryMessage,
  isTemporary,
  removeTemporaryMessages,
  setTemporaryPath,
  setTemporaryTitle,
  temporaryConversation,
  temporaryTree,
} from './temporary'

// Reading and writing a chat's messages, for saved chats (amber.db) and temporary chats (memory)
// alike. The chat on screen is one version of each message: the path marked on_path.

interface MessageRow {
  id: string
  conversation_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: number
  provider: string | null
  model: string | null
  via: 'text' | 'voice'
  target: ChatTarget
  error: string | null
  sources: string
  memories_used: number
  attachments: string
  reasoning: string
  starred_at: number | null
  parent_id: string | null
}

const parseList = <T>(json: string): T[] => {
  try {
    const value: unknown = JSON.parse(json)
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

const toMessage = (r: MessageRow, images: string[] = []): ChatMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  role: r.role,
  content: r.content,
  createdAt: r.created_at,
  provider: r.provider,
  model: r.model,
  via: r.via,
  target: r.target,
  error: r.error,
  sources: parseList<SourceRef>(r.sources),
  memoriesUsed: r.memories_used,
  attachments: parseList<string>(r.attachments ?? '[]'),
  images,
  reasoning: r.reasoning ?? '',
  starred: r.starred_at != null,
  parentId: r.parent_id ?? null,
  versionIds: [r.id],
})

/** Every message of a chat, including versions not shown, in the order they were written. */
export function treeOf(conversationId: string): BranchNode[] {
  if (isTemporary(conversationId)) return temporaryTree(conversationId)
  return getDb()
    .prepare('SELECT id, parent_id AS parentId, created_at AS createdAt FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid')
    .all(conversationId) as unknown as BranchNode[]
}

/** The messages shown: one version of each, from the first to the last, each knowing its other versions. */
export function messagesOf(conversationId: string): ChatMessage[] {
  const temporary = temporaryConversation(conversationId)
  let shown: ChatMessage[]
  if (temporary) shown = temporary.messages
  else {
    const images = imageIdsFor(conversationId)
    shown = (
      getDb().prepare('SELECT * FROM messages WHERE conversation_id = ? AND on_path = 1 ORDER BY created_at, rowid').all(conversationId) as unknown as MessageRow[]
    ).map((r) => toMessage(r, images.get(r.id)))
  }
  const tree = treeOf(conversationId)
  return shown.map((m) => ({ ...m, versionIds: versionsOf(tree, m.id) }))
}

/** Shows exactly the messages on this path, hiding the other versions. */
export function showPath(conversationId: string, ids: string[]): void {
  if (isTemporary(conversationId)) return setTemporaryPath(conversationId, ids)
  const db = getDb()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE messages SET on_path = 0 WHERE conversation_id = ?').run(conversationId)
    const show = db.prepare('UPDATE messages SET on_path = 1 WHERE id = ?')
    for (const id of ids) show.run(id)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function getConversation(id: string): { conversation: Conversation; messages: ChatMessage[] } | null {
  const temporary = temporaryConversation(id)
  if (temporary) return { conversation: temporary.conversation, messages: messagesOf(id) }
  const [conversation] = conversationsFrom(getDb().prepare(`${CONVERSATION_SELECT} WHERE c.id = ?`).all(id))
  if (!conversation) return null
  return { conversation, messages: messagesOf(id) }
}

// A temporary chat keeps everything in memory; these send each write to the right place.

export function storeMessage(m: ChatMessage): void {
  if (isTemporary(m.conversationId)) addTemporaryMessage(m)
  else insertMessage(m)
}

export function deleteMessages(conversationId: string, ids: string[]): void {
  if (isTemporary(conversationId)) return removeTemporaryMessages(conversationId, ids)
  const remove = getDb().prepare('DELETE FROM messages WHERE id = ?')
  for (const id of ids) remove.run(id)
}

export function projectIdOf(conversationId: string): string | null {
  const temporary = temporaryConversation(conversationId)
  if (temporary) return temporary.conversation.projectId
  const row = getDb().prepare('SELECT project_id FROM conversations WHERE id = ?').get(conversationId) as { project_id: string | null } | undefined
  return row?.project_id ?? null
}

export function setTitle(conversationId: string, title: string): void {
  if (isTemporary(conversationId)) setTemporaryTitle(conversationId, title)
  else getDb().prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, conversationId)
}

export function insertMessage(m: ChatMessage): void {
  getDb()
    .prepare(
      `INSERT INTO messages (id, conversation_id, role, content, created_at, provider, model, via, target, error, sources, memories_used, attachments, reasoning, parent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      m.id,
      m.conversationId,
      m.role,
      m.content,
      m.createdAt,
      m.provider,
      m.model,
      m.via,
      m.target,
      m.error,
      JSON.stringify(m.sources),
      m.memoriesUsed,
      JSON.stringify(m.attachments),
      m.reasoning,
      m.parentId,
    )
  getDb().prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(m.createdAt, m.conversationId)
}

