import { randomUUID } from 'node:crypto'
import { sanitizeDocumentName } from '@shared/documents'
import type { ChatMessage, ImageInput, ImageMime } from '@shared/types'
import type { ChatImage } from '../ai/types'
import { getDb } from '../storage/db'
import { temporaryImage } from './temporary'

// Pictures attached to a message: a photo of a question, a screenshot, a diagram. The window
// resizes them first; they are stored in Amber's database on this PC and sent only to the model
// that answers.

export const MAX_IMAGES_PER_MESSAGE = 4
/** Base64 characters per picture (about 6 MB of image). Resized pictures are far smaller. */
const MAX_BASE64_CHARS = 8_000_000
/** Only pictures from the last few messages go with a new question, so long chats stay fast. */
const RECENT_MESSAGES = 6
const MAX_PROMPT_IMAGES = 3

const MAGIC: Record<ImageMime, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
}

const isMime = (value: unknown): value is ImageMime => typeof value === 'string' && value in MAGIC

/** Checks a picture sent by the window: allowed type, real image bytes, sane size. */
export function validateImage(input: unknown): ImageInput & { bytes: Buffer } {
  if (typeof input !== 'object' || input === null) throw new Error('Bad picture')
  const raw = input as Record<string, unknown>
  const name = sanitizeDocumentName(raw.name) ?? 'picture'
  if (!isMime(raw.mime)) throw new Error(`${name}: Amber reads JPEG, PNG and WebP pictures`)
  if (typeof raw.data !== 'string' || raw.data.length === 0) throw new Error(`${name}: the picture is empty`)
  if (raw.data.length > MAX_BASE64_CHARS) throw new Error(`${name} is too large`)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw.data)) throw new Error(`${name}: the picture could not be read`)
  const bytes = Buffer.from(raw.data, 'base64')
  if (!MAGIC[raw.mime](bytes)) throw new Error(`${name}: the picture could not be read`)
  return { name, mime: raw.mime, data: raw.data, bytes }
}

export function saveImages(messageId: string, images: (ImageInput & { bytes: Buffer })[]): string[] {
  const insert = getDb().prepare('INSERT INTO images (id, message_id, name, mime, data, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  return images.map((image, i) => {
    const id = randomUUID()
    insert.run(id, messageId, image.name, image.mime, image.bytes, Date.now() + i)
    return id
  })
}

/** Picture ids per message, for every message in a conversation. */
export function imageIdsFor(conversationId: string): Map<string, string[]> {
  const rows = getDb()
    .prepare(
      `SELECT i.id, i.message_id AS messageId FROM images i JOIN messages m ON m.id = i.message_id
       WHERE m.conversation_id = ? ORDER BY i.created_at, i.rowid`,
    )
    .all(conversationId) as { id: string; messageId: string }[]
  const map = new Map<string, string[]>()
  for (const r of rows) map.set(r.messageId, [...(map.get(r.messageId) ?? []), r.id])
  return map
}

/** Gives a new version of a message the same pictures (copies, so each version keeps its own). */
export function copyImages(fromMessageId: string, toMessageId: string): string[] {
  const db = getDb()
  const rows = db.prepare('SELECT id FROM images WHERE message_id = ? ORDER BY created_at, rowid').all(fromMessageId) as { id: string }[]
  const copy = db.prepare('INSERT INTO images (id, message_id, name, mime, data, created_at) SELECT ?, ?, name, mime, data, created_at FROM images WHERE id = ?')
  return rows.map((r) => {
    const id = randomUUID()
    copy.run(id, toMessageId, r.id)
    return id
  })
}

/** A stored picture, or null. */
function storedImage(id: string): ChatImage | null {
  const row = getDb().prepare('SELECT mime, data FROM images WHERE id = ?').get(id) as { mime: string; data: Uint8Array } | undefined
  return row ? { mime: row.mime, data: Buffer.from(row.data).toString('base64') } : null
}

export function imageDataUrl(id: string): string {
  const image = temporaryImage(id) ?? storedImage(id)
  if (!image) throw new Error('That picture no longer exists')
  return `data:${image.mime};base64,${image.data}`
}

/**
 * The pictures that go with the next question: those in the last few messages, newest first,
 * at most three. Returned per message id so each stays with the words it was sent with.
 * A temporary chat passes its own lookup, since its pictures are only in memory.
 */
export function promptImages(history: ChatMessage[], lookup: (id: string) => ChatImage | null = storedImage): Map<string, ChatImage[]> {
  const map = new Map<string, ChatImage[]>()
  let count = 0
  for (const m of history.slice(-RECENT_MESSAGES).reverse()) {
    if (m.role !== 'user' || m.images.length === 0) continue
    const list: ChatImage[] = []
    for (const id of m.images) {
      if (count >= MAX_PROMPT_IMAGES) break
      const image = lookup(id)
      if (!image) continue
      list.push(image)
      count += 1
    }
    if (list.length) map.set(m.id, list)
    if (count >= MAX_PROMPT_IMAGES) break
  }
  return map
}
