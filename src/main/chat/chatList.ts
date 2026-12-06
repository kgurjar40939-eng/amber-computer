import { randomUUID } from 'node:crypto'
import type { SQLInputValue } from 'node:sqlite'
import type { ChatFilter, Conversation, StarredReply, Tag } from '@shared/types'
import { getDb } from '../storage/db'
import { ftsQuery } from './text'

// Listing and organising chats for the Chats page and Recents: search, filters, pins, tags,
// archive and starred replies.

export const CONVERSATION_SELECT = `SELECT c.id, c.title, c.created_at AS createdAt, c.updated_at AS updatedAt, c.project_id AS projectId,
  c.pinned_at AS pinnedAt, c.archived_at AS archivedAt, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.on_path = 1) AS messageCount,
  (SELECT json_group_array(json_object('id', t.id, 'name', t.name) ORDER BY t.name COLLATE NOCASE)
     FROM conversation_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.conversation_id = c.id) AS tags
  FROM conversations c`

/** Turns rows of CONVERSATION_SELECT into conversations (the tags arrive as JSON). */
export function conversationsFrom(rows: unknown[]): Conversation[] {
  return (rows as (Omit<Conversation, 'tags'> & { tags: string | null })[]).map((r) => {
    let tags: Tag[] = []
    try {
      tags = JSON.parse(r.tags ?? '[]') as Tag[]
    } catch {
      tags = []
    }
    return { ...r, tags }
  })
}

/** Pinned chats first (the most recently pinned on top), then the most recently used. */
const ORDER = 'ORDER BY c.pinned_at IS NULL, c.pinned_at DESC, c.updated_at DESC'

export const MAX_PINNED = 10

const DAY = 86_400_000

/** Start of today on this computer's clock (local time zone), in milliseconds. */
function startOfToday(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** The WHERE conditions for a filter, kept separate so each one can be tested on its own. */
export function filterClauses(filter: ChatFilter, now = Date.now()): { where: string[]; params: SQLInputValue[] } {
  const where: string[] = [filter.archived ? 'c.archived_at IS NOT NULL' : 'c.archived_at IS NULL']
  const params: SQLInputValue[] = []
  if (filter.tagId) {
    where.push('EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.conversation_id = c.id AND ct.tag_id = ?)')
    params.push(filter.tagId)
  }
  // Dates are when the chat was last used. "7 days" and "30 days" include today.
  if (filter.date === 'today') {
    where.push('c.updated_at >= ?')
    params.push(startOfToday(now))
  } else if (filter.date === 'week' || filter.date === 'month') {
    where.push('c.updated_at >= ?')
    params.push(now - (filter.date === 'week' ? 7 : 30) * DAY)
  } else if (filter.date === 'older') {
    where.push('c.updated_at < ?')
    params.push(now - 30 * DAY)
  }
  if (filter.model) {
    where.push("EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'assistant' AND m.model = ?)")
    params.push(filter.model)
  }
  if (filter.projectId) {
    where.push('c.project_id = ?')
    params.push(filter.projectId)
  }
  if (filter.has === 'documents') {
    where.push(
      "(EXISTS (SELECT 1 FROM documents d WHERE d.conversation_id = c.id) OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.attachments != '[]'))",
    )
  } else if (filter.has === 'pictures') {
    where.push('EXISTS (SELECT 1 FROM images i JOIN messages m ON m.id = i.message_id WHERE m.conversation_id = c.id)')
  }
  return { where, params }
}

/** Every model that has answered in a chat, for the model filter. */
export function chatModels(): string[] {
  return (
    getDb().prepare("SELECT DISTINCT model FROM messages WHERE role = 'assistant' AND model IS NOT NULL AND model != '' ORDER BY model").all() as {
      model: string
    }[]
  ).map((r) => r.model)
}

/** Chats whose title or messages contain the words. */
function searchIds(q: string): string[] {
  const db = getDb()
  const ids = new Set<string>()
  for (const r of db.prepare('SELECT id FROM conversations WHERE title LIKE ?').all(`%${q}%`) as { id: string }[]) ids.add(r.id)
  const fts = ftsQuery(q)
  if (fts) {
    try {
      const rows = db
        .prepare(
          `SELECT DISTINCT m.conversation_id AS id FROM messages_fts f JOIN messages m ON m.rowid = f.rowid
           WHERE messages_fts MATCH ? AND m.on_path = 1 LIMIT 200`,
        )
        .all(fts) as { id: string }[]
      for (const r of rows) ids.add(r.id)
    } catch {
      // A query FTS cannot parse simply finds nothing.
    }
  }
  return [...ids]
}

export function listConversations(query: string, filter: ChatFilter = {}): Conversation[] {
  const { where, params } = filterClauses(filter)
  const q = query.trim()
  if (q) {
    const ids = searchIds(q)
    if (ids.length === 0) return []
    where.push(`c.id IN (${ids.map(() => '?').join(',')})`)
    params.push(...ids)
  }
  const sql = `${CONVERSATION_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${ORDER} LIMIT 500`
  return conversationsFrom(getDb().prepare(sql).all(...params))
}

// ---------------------------------------------------------------- tags

const MAX_TAG = 30

function cleanTagName(name: string): string {
  const clean = String(name).replace(/\s+/g, ' ').trim().slice(0, MAX_TAG)
  if (!clean) throw new Error('A tag needs a name')
  return clean
}

export function listTags(): Tag[] {
  return getDb()
    .prepare(
      `SELECT t.id, t.name, (SELECT COUNT(*) FROM conversation_tags ct WHERE ct.tag_id = t.id) AS chatCount
       FROM tags t ORDER BY t.name COLLATE NOCASE`,
    )
    .all() as unknown as Tag[]
}

/** Adds a tag to chats, creating it the first time; "physics" and "Physics" are the same tag. */
export function applyTag(conversationIds: string[], name: string): Tag {
  const db = getDb()
  const clean = cleanTagName(name)
  let tag = db.prepare('SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE').get(clean) as { id: string; name: string } | undefined
  if (!tag) {
    tag = { id: randomUUID(), name: clean }
    db.prepare('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)').run(tag.id, tag.name, Date.now())
  }
  const add = db.prepare('INSERT OR IGNORE INTO conversation_tags (conversation_id, tag_id) SELECT id, ? FROM conversations WHERE id = ?')
  for (const id of conversationIds) add.run(tag.id, id)
  return listTags().find((t) => t.id === tag.id)!
}

export function removeTagFrom(conversationIds: string[], tagId: string): void {
  const remove = getDb().prepare('DELETE FROM conversation_tags WHERE conversation_id = ? AND tag_id = ?')
  for (const id of conversationIds) remove.run(id, tagId)
}

export function renameTag(tagId: string, name: string): Tag {
  const db = getDb()
  const clean = cleanTagName(name)
  const other = db.prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE AND id != ?').get(clean, tagId)
  if (other) throw new Error(`There is already a tag called “${clean}”`)
  db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(clean, tagId)
  const tag = listTags().find((t) => t.id === tagId)
  if (!tag) throw new Error('That tag no longer exists')
  return tag
}

/** Deletes the tag itself; the chats it was on stay. */
export function deleteTag(tagId: string): void {
  getDb().prepare('DELETE FROM tags WHERE id = ?').run(tagId)
}

// ---------------------------------------------------------------- moving, archive, pins and stars

/** Moves chats into a project (they then share its instructions and documents), or out of one. */
export function moveChatsToProject(ids: string[], projectId: string | null): void {
  const db = getDb()
  if (projectId && !db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new Error('That project no longer exists')
  const move = db.prepare('UPDATE conversations SET project_id = ? WHERE id = ?')
  for (const id of ids) move.run(projectId, id)
}

/** Archiving hides chats from Recents and the main list (and unpins them); restoring brings them back. */
export function archiveChats(ids: string[], archived: boolean): void {
  const db = getDb()
  if (!archived) {
    const restore = db.prepare('UPDATE conversations SET archived_at = NULL WHERE id = ?')
    for (const id of ids) restore.run(id)
    return
  }
  const archive = db.prepare('UPDATE conversations SET archived_at = ?, pinned_at = NULL WHERE id = ? AND archived_at IS NULL')
  const now = Date.now()
  for (const id of ids) archive.run(now, id)
}

/** Pins a chat to the top of Chats and Recents, up to ten. */
export function pinChat(id: string, pinned: boolean): void {
  const db = getDb()
  const row = db.prepare('SELECT pinned_at, archived_at FROM conversations WHERE id = ?').get(id) as
    | { pinned_at: number | null; archived_at: number | null }
    | undefined
  if (!row) throw new Error('That conversation no longer exists')
  if (!pinned) return void db.prepare('UPDATE conversations SET pinned_at = NULL WHERE id = ?').run(id)
  if (row.pinned_at !== null) return
  if (row.archived_at !== null) throw new Error('Restore this chat from Archived before pinning it.')
  const { n, last } = db.prepare('SELECT COUNT(*) AS n, MAX(pinned_at) AS last FROM conversations WHERE pinned_at IS NOT NULL').get() as {
    n: number
    last: number | null
  }
  if (n >= MAX_PINNED) throw new Error(`You can pin up to ${MAX_PINNED} chats. Unpin one first.`)
  // Strictly after the last pin, so two pins in the same millisecond keep their order.
  db.prepare('UPDATE conversations SET pinned_at = ? WHERE id = ?').run(Math.max(Date.now(), (last ?? 0) + 1), id)
}

/** The start of a reply as one line of plain text: no Markdown marks, code or citation tags. */
export function plainSnippet(markdown: string, max = 160): string {
  const text = markdown
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\s?\[[SW]\d{1,2}\]/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>|~$]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** Only Amber's replies can be starred. */
export function starReply(messageId: string, starred: boolean): void {
  getDb()
    .prepare("UPDATE messages SET starred_at = ? WHERE id = ? AND role = 'assistant'")
    .run(starred ? Date.now() : null, messageId)
}

export function starredReplies(): StarredReply[] {
  const rows = getDb()
    .prepare(
      `SELECT m.id AS messageId, m.conversation_id AS conversationId, c.title AS conversationTitle, m.content, m.starred_at AS starredAt
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE m.starred_at IS NOT NULL ORDER BY m.starred_at DESC LIMIT 500`,
    )
    .all() as unknown as (Omit<StarredReply, 'snippet'> & { content: string })[]
  return rows.map(({ content, ...r }) => ({ ...r, snippet: plainSnippet(content) }))
}
