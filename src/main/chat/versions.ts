import type { ChatMessage } from '@shared/types'
import { assertIdle } from './answering'
import { pathShowing } from './branches'
import { deleteMessages, messagesOf, showPath, treeOf } from './messageStore'

// Moving between versions of a message, and settling a comparison of two models.

/** Shows another version of a message, with the newest line of the chat that follows it. */
export function showVersion(conversationId: string, messageId: string): ChatMessage[] {
  assertIdle(conversationId)
  const tree = treeOf(conversationId)
  if (!tree.some((m) => m.id === messageId)) throw new Error('That version no longer exists')
  showPath(conversationId, pathShowing(tree, messageId))
  return messagesOf(conversationId)
}

/** After comparing two models: keeps one answer, deletes the other, and shows the one kept. */
export function keepVersion(conversationId: string, keepId: string, discardId: string): ChatMessage[] {
  assertIdle(conversationId)
  const tree = treeOf(conversationId)
  const keep = tree.find((m) => m.id === keepId)
  const discard = tree.find((m) => m.id === discardId)
  if (!keep || !discard || keepId === discardId || keep.parentId !== discard.parentId) throw new Error('Those answers can no longer be compared')
  // Never delete an answer the chat has carried on from.
  if (tree.some((m) => m.parentId === discardId)) throw new Error('The chat continued from that answer, so it was kept')
  deleteMessages(conversationId, [discardId])
  showPath(conversationId, pathShowing(treeOf(conversationId), keepId))
  return messagesOf(conversationId)
}
