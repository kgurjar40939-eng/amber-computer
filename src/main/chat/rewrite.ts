import { randomUUID } from 'node:crypto'
import type { ChatMessage, RewriteStyle } from '@shared/types'
import { planRoute, planRouteForPrivate, routeChat } from '../ai/router'
import { ProviderError, type ChatTurn } from '../ai/types'
import { emit } from '../events'
import { logActivity } from '../storage/db'
import { getSettings } from '../storage/settings'
import { active, assertIdle } from './answering'
import { pathTo, versionsOf } from './branches'
import { documentsFor } from './documents'
import { messagesOf, projectIdOf, showPath, storeMessage, treeOf } from './messageStore'
import { presetById } from './presets'
import { isTemporary, temporaryDocuments } from './temporary'
import { ThinkSplitter } from './text'

// Rewriting one of Amber's replies (shorter, simpler, more detail, in Hindi, in English). The
// model sees the question and its own answer as an ordinary conversation, then the request.

export const REWRITE_STYLES: readonly RewriteStyle[] = ['shorter', 'simpler', 'detail', 'hindi', 'english']

const ASK: Record<RewriteStyle, string> = {
  shorter: 'Rewrite your answer above so it is much shorter. Keep only what matters most.',
  simpler: 'Rewrite your answer above in simpler words, for a 14-year-old: short sentences, no jargon, and one everyday example if it helps.',
  detail: 'Rewrite your answer above with more detail: explain each step, add an example, and cover anything that was left out.',
  hindi: 'Rewrite your answer above in Hindi, in Devanagari script. Keep names, technical terms, formulas and code as they are.',
  english: 'Rewrite your answer above in English.',
}

const KEEP =
  'Keep the facts, formulas, code and any citation marks such as [S1] correct. Reply with the rewritten answer only, without saying that it is a rewrite.'

export function rewriteTurns(systemPrompt: string, question: string, answer: string, style: RewriteStyle): ChatTurn[] {
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: question },
    { role: 'assistant', content: answer },
    { role: 'user', content: `${ASK[style]} ${KEEP}` },
  ]
}

/**
 * Starts writing a new version of a reply. Until it is stored, the chat on screen still shows the
 * old version; the window shows the new one arriving in its place. Tokens arrive as events.
 */
export function rewriteReply(conversationId: string, messageId: string, style: RewriteStyle): { assistantId: string; messages: ChatMessage[] } {
  assertIdle(conversationId)
  const shown = messagesOf(conversationId)
  const index = shown.findIndex((m) => m.id === messageId)
  const reply = shown[index]
  if (!reply || reply.role !== 'assistant' || !reply.content.trim()) throw new Error('That reply can no longer be rewritten')
  const question = index > 0 ? shown[index - 1].content : ''
  // Replies drawn from files or pictures are private like them: they only go online if allowed.
  const privateContent =
    shown.some((m) => m.images.length > 0) ||
    temporaryDocuments(conversationId).length > 0 ||
    documentsFor(conversationId, projectIdOf(conversationId)).length > 0
  const assistantId = randomUUID()
  void writeRewrite(conversationId, assistantId, reply, question, style, privateContent)
  return { assistantId, messages: shown.slice(0, index) }
}

async function writeRewrite(
  conversationId: string,
  assistantId: string,
  reply: ChatMessage,
  question: string,
  style: RewriteStyle,
  privateContent: boolean,
): Promise<void> {
  const controller = new AbortController()
  active.set(conversationId, controller)
  let content = ''
  let error: string | null = null
  let provider: string | null = null
  let model: string | null = null
  const splitter = new ThinkSplitter()
  const take = (text: string): void => {
    if (!text) return
    content += text
    emit({ type: 'chat:token', conversationId, messageId: assistantId, token: text })
  }
  try {
    const plan = privateContent ? await planRouteForPrivate() : await planRoute()
    const turns = rewriteTurns(presetById(getSettings().ai.preset).systemPrompt, question, reply.content, style)
    // A thinking model's reasoning is not kept for a rewrite: only the new wording matters.
    const result = await routeChat(plan, turns, (token, kind) => kind !== 'reasoning' && take(splitter.push(token).content), controller.signal)
    provider = result.provider
    model = result.model
  } catch (e) {
    error = e instanceof ProviderError && e.kind === 'aborted' ? null : e instanceof Error ? e.message : String(e)
    if (error && !isTemporary(conversationId)) logActivity('chat-error', error)
  } finally {
    active.delete(conversationId)
  }
  take(splitter.end().content)
  const message: ChatMessage = {
    ...reply,
    id: assistantId,
    content,
    createdAt: Date.now(),
    provider,
    model,
    target: 'amber',
    error,
    memoriesUsed: 0,
    reasoning: '',
    starred: false,
    versionIds: [assistantId],
  }
  try {
    storeMessage(message)
    showPath(conversationId, pathTo(treeOf(conversationId), assistantId))
    message.versionIds = versionsOf(treeOf(conversationId), assistantId)
  } catch {
    // The chat was deleted while the rewrite was being written; nothing to store.
  }
  emit({ type: 'chat:done', conversationId, message })
}
