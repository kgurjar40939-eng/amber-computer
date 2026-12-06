import { randomUUID } from 'node:crypto'
import type { ChatMessage, Conversation, DocumentInput, ImageInput } from '@shared/types'
import type { ChatImage } from '../ai/types'
import type { BranchNode } from './branches'
import type { StoredDocument } from './documents'

// Temporary chats live only in this process's memory: nothing about them is written to amber.db
// (no messages, documents, pictures or activity entries). Leaving the chat or quitting Amber
// discards them.

/** A message kept in memory, with whether it is on the version shown. */
type StoredMessage = ChatMessage & { onPath: boolean }

interface TemporaryChat {
  conversation: Conversation
  /** Every message, including versions not shown. */
  messages: StoredMessage[]
  documents: StoredDocument[]
  /** Picture id → picture. */
  images: Map<string, ChatImage>
}

const chats = new Map<string, TemporaryChat>()

export const isTemporary = (conversationId: string): boolean => chats.has(conversationId)

export function createTemporary(conversationId: string, title: string, projectId: string | null): void {
  const now = Date.now()
  chats.set(conversationId, {
    conversation: { id: conversationId, title, createdAt: now, updatedAt: now, messageCount: 0, projectId, pinnedAt: null, tags: [], archivedAt: null },
    messages: [],
    documents: [],
    images: new Map(),
  })
}

export function discardTemporary(conversationId: string): void {
  chats.delete(conversationId)
}

/** The conversation and copies of the messages shown (one version of each), shaped like the stored ones. */
export function temporaryConversation(conversationId: string): { conversation: Conversation; messages: ChatMessage[] } | null {
  const chat = chats.get(conversationId)
  if (!chat) return null
  const shown = chat.messages.filter((m) => m.onPath)
  return {
    conversation: { ...chat.conversation, messageCount: shown.length },
    messages: shown.map(({ onPath: _shown, ...m }) => {
      void _shown
      return { ...m, images: [...m.images], sources: [...m.sources], attachments: [...m.attachments], versionIds: [...m.versionIds] }
    }),
  }
}

/** Every message's place in the chat, including versions not shown. */
export function temporaryTree(conversationId: string): BranchNode[] {
  return (chats.get(conversationId)?.messages ?? []).map(({ id, parentId, createdAt }) => ({ id, parentId, createdAt }))
}

/** Shows exactly these messages (one path through the versions). */
export function setTemporaryPath(conversationId: string, ids: string[]): void {
  const shown = new Set(ids)
  for (const m of chats.get(conversationId)?.messages ?? []) m.onPath = shown.has(m.id)
}

export function setTemporaryTitle(conversationId: string, title: string): void {
  const chat = chats.get(conversationId)
  if (chat) chat.conversation.title = title
}

export function addTemporaryMessage(message: ChatMessage): void {
  const chat = chats.get(message.conversationId)
  if (!chat) return
  chat.messages.push({ ...message, onPath: true })
  chat.conversation.updatedAt = message.createdAt
}

export function removeTemporaryMessages(conversationId: string, ids: string[]): void {
  const chat = chats.get(conversationId)
  if (!chat) return
  const gone = new Set(ids)
  const kept = chat.messages.filter((m) => !gone.has(m.id))
  // Pictures no message refers to any more go too.
  const used = new Set(kept.flatMap((m) => m.images))
  for (const id of chat.images.keys()) if (!used.has(id)) chat.images.delete(id)
  chat.messages = kept
}

export function addTemporaryImages(conversationId: string, images: ImageInput[]): string[] {
  const chat = chats.get(conversationId)
  if (!chat) return []
  return images.map((image) => {
    const id = randomUUID()
    chat.images.set(id, { mime: image.mime, data: image.data })
    return id
  })
}

/** A picture from any temporary chat, or null if it isn't one of theirs. */
export function temporaryImage(id: string): ChatImage | null {
  for (const chat of chats.values()) {
    const image = chat.images.get(id)
    if (image) return image
  }
  return null
}

export function addTemporaryDocument(conversationId: string, doc: DocumentInput): void {
  chats.get(conversationId)?.documents.push({ id: randomUUID(), name: doc.name, kind: doc.kind, unitCount: doc.unitCount, sections: doc.sections })
}

export const temporaryDocuments = (conversationId: string): StoredDocument[] => chats.get(conversationId)?.documents ?? []
