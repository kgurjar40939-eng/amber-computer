import { randomUUID } from 'node:crypto'
import type { AnswerOptions, ChatMessage, ChatTarget, PickedModel, SendRequest, SendResult, SourceRef } from '@shared/types'
import { planForModel, planRoute, planRouteForPrivate, routeChat } from '../ai/router'
import { ProviderError } from '../ai/types'
import { webSearch } from '../ai/webSearch'
import { emit, notifyIfAway } from '../events'
import { hermesChat } from '../hermes/hermes'
import { createNote, retrieveForChat, type RetrievedChunk } from '../obsidian/vault'
import { getDb, logActivity } from '../storage/db'
import { getSettings } from '../storage/settings'
import { active } from './answering'
import { chunksFor, documentsFor, saveDocument, validateDocument } from './documents'
import { pathShowing, pathTo, versionsOf } from './branches'
import { copyImages, MAX_IMAGES_PER_MESSAGE, promptImages, saveImages, validateImage } from './images'
import { addMemory, explicitMemoryCue, relevantMemories } from './memory'
import { presetById } from './presets'
import { getProject } from './projects'
import {
  deleteMessages,
  getConversation,
  insertMessage,
  messagesOf,
  projectIdOf,
  setTitle,
  showPath,
  storeMessage,
  treeOf,
} from './messageStore'
import { buildPrompt, citedTags, type Passage, type WebSource } from './prompt'
import { isAboutDocuments, QUIZ_WORDS, selectPassages, spreadPassages, verifyCitations } from './retrieval'
import {
  addTemporaryDocument,
  addTemporaryImages,
  addTemporaryMessage,
  createTemporary,
  discardTemporary,
  isTemporary,
  temporaryDocuments,
  temporaryImage,
} from './temporary'
import { ThinkSplitter, titleFrom } from './text'

export { getConversation }

/** Leaving a temporary chat: it is forgotten, and any reply still coming is stopped. */
export function discardTemporaryChat(conversationId: string): void {
  if (!isTemporary(conversationId)) return
  active.get(conversationId)?.abort()
  discardTemporary(conversationId)
}

export function isGenerating(conversationId: string): boolean {
  return active.has(conversationId)
}

function userMessage(
  conversationId: string,
  parentId: string | null,
  text: string,
  via: 'text' | 'voice',
  target: ChatTarget,
  attachments: string[],
  images: string[] = [],
): ChatMessage {
  const id = randomUUID()
  return {
    id,
    conversationId,
    role: 'user',
    content: text,
    createdAt: Date.now(),
    provider: null,
    model: null,
    via,
    target,
    error: null,
    sources: [],
    memoriesUsed: 0,
    attachments,
    images,
    reasoning: '',
    starred: false,
    parentId,
    versionIds: [id],
  }
}

/** Sent when you attach a picture without typing anything. */
export const PICTURE_ONLY_TEXT = 'Look at this picture and help me with it.'

/** Stores the user's message (and any documents) and starts the reply. Tokens arrive as events. */
export async function sendMessage(request: SendRequest): Promise<SendResult> {
  const images = Array.isArray(request.images) ? request.images.slice(0, MAX_IMAGES_PER_MESSAGE).map(validateImage) : []
  const text = String(request.text ?? '').trim().slice(0, 20_000) || (images.length ? PICTURE_ONLY_TEXT : '')
  if (!text) throw new Error('Type a message first')
  const target: ChatTarget = request.target === 'hermes' ? 'hermes' : 'amber'
  const via = request.via === 'voice' ? 'voice' : 'text'
  const documents = Array.isArray(request.documents) ? request.documents.slice(0, 5).map(validateDocument) : []
  if (documents.length && target === 'hermes') throw new Error('Documents can only be attached when Amber answers')
  if (images.length && target === 'hermes') throw new Error('Pictures can only be attached when Amber answers')
  const db = getDb()
  let conversationId = typeof request.conversationId === 'string' ? request.conversationId : null
  const temporary = conversationId ? isTemporary(conversationId) : request.temporary === true
  if (temporary && target === 'hermes') throw new Error('Hermes keeps its own history, so it can’t answer in a temporary chat. Choose a model instead.')
  const compareWith = target === 'amber' ? (request.compareWith ?? null) : null
  if (conversationId && !temporary && !db.prepare('SELECT 1 FROM conversations WHERE id = ?').get(conversationId)) conversationId = null
  if (conversationId && active.has(conversationId)) throw new Error('Amber is still answering. Stop it first.')
  if (!conversationId) {
    conversationId = randomUUID()
    const projectId = typeof request.projectId === 'string' && getProject(request.projectId) ? request.projectId : null
    const now = Date.now()
    if (temporary) createTemporary(conversationId, titleFrom(text), projectId)
    else db.prepare('INSERT INTO conversations (id, title, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?)').run(conversationId, titleFrom(text), now, now, projectId)
  }
  // A new message follows the last one shown.
  const parentId = messagesOf(conversationId).at(-1)?.id ?? null
  const message = userMessage(conversationId, parentId, text, via, target, documents.map((d) => d.name))
  if (temporary) {
    for (const doc of documents) addTemporaryDocument(conversationId, doc)
    message.images = addTemporaryImages(conversationId, images)
    addTemporaryMessage(message)
  } else {
    for (const doc of documents) saveDocument(doc, { conversationId })
    insertMessage(message)
    if (images.length) message.images = saveImages(message.id, images)
  }
  const assistantId = randomUUID()
  const compareId = compareWith ? randomUUID() : null
  const options: GenerateOptions = { webSearch: request.webSearch === true, study: request.study === true }
  void (async () => {
    const stopped = await generate(conversationId, assistantId, message.id, text, target, via, options)
    // Comparing: the second model answers after the first, never at the same time, unless you pressed Stop.
    if (compareWith && compareId && !stopped) {
      await generate(conversationId, compareId, message.id, text, target, via, { ...options, model: compareWith, keepShownId: assistantId })
    }
  })()
  const { title } = getConversation(conversationId)!.conversation
  return { conversationId, title, userMessage: message, assistantId, compareId }
}

interface GenerateOptions {
  webSearch: boolean
  study: boolean
  /** Comparing: the second model, instead of the usual choice. */
  model?: PickedModel
  /** Comparing: keep this answer shown after storing the new one (the new one becomes a version). */
  keepShownId?: string
}

const answerOptions = (o: AnswerOptions | undefined): GenerateOptions => ({ webSearch: o?.webSearch === true, study: o?.study === true })

async function generate(
  conversationId: string,
  assistantId: string,
  /** The message this reply answers. */
  parentId: string,
  userText: string,
  target: ChatTarget,
  via: 'text' | 'voice',
  options: GenerateOptions,
): Promise<boolean> {
  const controller = new AbortController()
  active.set(conversationId, controller)
  const settings = getSettings()
  let content = ''
  let reasoning = ''
  let provider: string | null = null
  let model: string | null = null
  let error: string | null = null
  let notes: RetrievedChunk[] = []
  let passages: Passage[] = []
  let web: WebSource[] = []
  let memoriesUsed = 0
  const splitter = new ThinkSplitter()
  const send = (token: string, isReasoning: boolean): void =>
    emit({ type: 'chat:token', conversationId, messageId: assistantId, token, reasoning: isReasoning || undefined })
  const take = (part: { reasoning: string; content: string }): void => {
    if (part.reasoning) {
      reasoning += part.reasoning
      send(part.reasoning, true)
    }
    if (part.content) {
      content += part.content
      send(part.content, false)
    }
  }
  const onToken = (token: string, kind?: 'reasoning'): void => {
    if (kind === 'reasoning') take({ reasoning: token, content: '' })
    else take(splitter.push(token))
  }
  const activity = (text: string | null): void => emit({ type: 'chat:activity', conversationId, text })
  // A temporary chat neither uses nor creates memories, and leaves nothing in the database.
  const temporary = isTemporary(conversationId)
  const useMemory = settings.memory.enabled && !temporary

  try {
    // The second answer of a comparison doesn't save the same memory again.
    if (useMemory && !options.model) {
      const cue = explicitMemoryCue(userText)
      if (cue) {
        const memory = addMemory(cue.text, cue.category, conversationId)
        emit({ type: 'chat:memory', conversationId, memory })
      }
    }
    const history = messagesOf(conversationId)
    if (target === 'hermes') {
      provider = 'hermes'
      model = 'hermes-agent'
      const turns = history.filter((m) => m.content).slice(-20).map((m) => ({ role: m.role, content: m.content }))
      await hermesChat(turns, onToken, controller.signal)
    } else {
      const projectId = projectIdOf(conversationId)
      const project = projectId ? getProject(projectId) : null
      const docs = [...temporaryDocuments(conversationId), ...documentsFor(conversationId, project?.id ?? null)]
      const pictures = temporary ? promptImages(history, temporaryImage) : promptImages(history)
      // Documents and pictures never go to the cloud unless you allowed it: hybrid answers locally instead.
      const privateContent = docs.length > 0 || pictures.size > 0
      const plan = options.model
        ? await planForModel(options.model.provider, options.model.model, privateContent)
        : privateContent
          ? await planRouteForPrivate()
          : await planRoute()
      if (options.model && plan.blocked) throw new Error(`${options.model.label || options.model.model} can’t answer here: ${plan.reason}.`)
      const notesMayLeave = plan.provider === 'ollama' || settings.ai.allowCloudForPrivate
      if (settings.obsidian.useInChat && notesMayLeave) notes = retrieveForChat(userText)
      const memories = useMemory ? relevantMemories(userText) : []
      memoriesUsed = memories.length
      const preset = presetById(via === 'voice' && settings.voice.speakReplies ? 'voice' : settings.ai.preset)

      if (docs.length) {
        const chunks = chunksFor(docs)
        const previous = [...history].reverse().find((m) => m.role === 'assistant')
        const followsDocumentAnswer = Boolean(previous?.sources.some((s) => s.kind === 'doc'))
        // Only questions about the documents get excerpts, so "what is 15 × 4?" is answered normally.
        // A quiz or flashcards draw on passages spread through the whole document.
        const quiz = QUIZ_WORDS.test(userText)
        if (quiz || isAboutDocuments(userText, chunks, followsDocumentAnswer)) {
          const questions = history.filter((m) => m.role === 'user').map((m) => m.content).slice(-3)
          const budgetChars = Math.floor(settings.ai.numCtx * 0.4 * 3.5)
          const chosen = quiz ? spreadPassages(chunks, budgetChars) : selectPassages(questions, chunks, budgetChars).passages
          passages = chosen.map((p, i) => ({
            id: `S${i + 1}`,
            documentName: p.documentName,
            location: p.location,
            text: p.text,
          }))
        }
      }

      if (options.webSearch) {
        activity('Searching the web…')
        try {
          const { pages, note } = await webSearch(userText, temporary)
          if (note) error = note
          const perPage = Math.max(600, Math.min(2500, Math.floor((settings.ai.numCtx * 0.3 * 3.5) / Math.max(1, pages.length))))
          web = pages.map((p, i) => ({ id: `W${i + 1}`, title: p.title, url: p.url, text: p.text.slice(0, perPage) }))
        } catch (e) {
          error = `Web search didn't work (${e instanceof Error ? e.message : String(e)}), so this answer is from the model's own knowledge.`
          web = []
        }
        activity(null)
      }

      const turns = buildPrompt({
        systemPrompt: preset.systemPrompt,
        instructions: settings.profile.instructions,
        project: project ? { name: project.name, instructions: project.instructions } : null,
        memories,
        sources: notes,
        passages,
        web,
        history,
        images: pictures,
        study: options.study,
        budget: Math.floor(settings.ai.numCtx * 0.75),
      })
      const result = await routeChat(plan, turns, onToken, controller.signal, { fallback: !options.model })
      provider = result.provider
      model = result.model
    }
  } catch (e) {
    if (e instanceof ProviderError && e.kind === 'aborted') error = null
    else error = e instanceof Error ? e.message : String(e)
    if (error && !temporary) logActivity('chat-error', error)
  } finally {
    active.delete(conversationId)
    activity(null)
  }
  take(splitter.end())

  const sources: SourceRef[] = notes.map(({ path, title, heading, vault }) => ({ kind: 'note', path, title, heading, vault }))
  if (passages.length && content) {
    // Fixes tags that clearly point at the wrong passage and drops tags for passages never given.
    content = verifyCitations(content, passages.length, passages.map((p) => p.text))
    const cited = citedTags(content, 'S').map((n) => passages[n - 1]).filter(Boolean)
    const seen = new Set<string>()
    for (const p of cited.length ? cited : passages) {
      const key = `${p.documentName}#${p.location}`
      if (seen.has(key) || seen.size >= 8) continue
      seen.add(key)
      sources.push({ kind: 'doc', path: p.documentName, title: p.documentName, heading: p.location, vault: null })
    }
  }
  if (web.length) {
    const cited = citedTags(content, 'W').map((n) => web[n - 1]).filter(Boolean)
    const rest = web.filter((w) => !cited.includes(w))
    for (const w of [...cited, ...rest]) sources.push({ kind: 'web', path: w.url, title: w.title, heading: null, vault: null, url: w.url })
  }

  const message: ChatMessage = {
    id: assistantId,
    conversationId,
    role: 'assistant',
    content,
    createdAt: Date.now(),
    provider,
    model,
    via,
    target,
    error,
    sources,
    memoriesUsed,
    attachments: [],
    images: [],
    reasoning,
    starred: false,
    parentId,
    versionIds: [assistantId],
  }
  if (temporary) addTemporaryMessage(message)
  else {
    try {
      insertMessage(message)
    } catch {
      // The conversation was deleted while answering; nothing to store.
    }
  }
  try {
    if (options.keepShownId) showPath(conversationId, pathTo(treeOf(conversationId), options.keepShownId))
    message.versionIds = versionsOf(treeOf(conversationId), assistantId)
  } catch {
    // The chat was deleted meanwhile.
  }
  emit({ type: 'chat:done', conversationId, message })
  if (content && !error) notifyIfAway(target === 'hermes' ? 'Hermes replied' : 'Amber replied', content)
  return controller.signal.aborted
}

export function stopGeneration(conversationId: string): void {
  active.get(conversationId)?.abort()
}

/** Re-runs the last user message: the previous reply is replaced. */
export function regenerate(conversationId: string, options?: AnswerOptions): { assistantId: string } {
  if (active.has(conversationId)) throw new Error('Amber is still answering. Stop it first.')
  const messages = messagesOf(conversationId)
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  if (!lastUser) throw new Error('Nothing to regenerate')
  deleteMessages(
    conversationId,
    messages.filter((x) => x.createdAt >= lastUser.createdAt && x.role === 'assistant').map((m) => m.id),
  )
  const assistantId = randomUUID()
  void generate(conversationId, assistantId, lastUser.id, lastUser.content, lastUser.target, lastUser.via, answerOptions(options))
  return { assistantId }
}

/**
 * Adds a new version of one of your messages and answers it. The old version, and everything
 * that followed it, stay as they were; the switcher under the message moves between them.
 * Pictures on the message go with the new version too.
 */
export function editMessage(conversationId: string, messageId: string, text: string, options?: AnswerOptions): { assistantId: string; messages: ChatMessage[] } {
  if (active.has(conversationId)) throw new Error('Amber is still answering. Stop it first.')
  const clean = String(text).trim().slice(0, 20_000)
  if (!clean) throw new Error('Type a message first')
  const old = messagesOf(conversationId).find((m) => m.id === messageId)
  if (!old || old.role !== 'user') throw new Error('That message can no longer be edited')
  const message = userMessage(conversationId, old.parentId, clean, old.via, old.target, old.attachments, old.images)
  if (!isTemporary(conversationId)) message.images = []
  storeMessage(message)
  if (!isTemporary(conversationId) && old.images.length) message.images = copyImages(old.id, message.id)
  showPath(conversationId, pathShowing(treeOf(conversationId), message.id))
  if (old.parentId === null) setTitle(conversationId, titleFrom(clean))
  const assistantId = randomUUID()
  void generate(conversationId, assistantId, message.id, clean, old.target, old.via, answerOptions(options))
  return { assistantId, messages: messagesOf(conversationId) }
}

export function renameConversation(id: string, title: string): void {
  const clean = String(title).trim().slice(0, 120)
  if (!clean) throw new Error('A title cannot be empty')
  setTitle(id, clean)
}

export function removeConversation(id: string): void {
  if (isTemporary(id)) return discardTemporaryChat(id)
  active.get(id)?.abort()
  getDb().prepare('DELETE FROM conversations WHERE id = ?').run(id)
}

export function removeConversations(ids: string[]): void {
  for (const id of ids) removeConversation(id)
}

export function removeAllConversations(): void {
  for (const c of active.values()) c.abort()
  getDb().exec('DELETE FROM messages; DELETE FROM documents WHERE conversation_id IS NOT NULL; DELETE FROM conversations;')
}

export function stopAll(): void {
  for (const c of active.values()) c.abort()
}

export async function saveConversationToObsidian(id: string): Promise<string> {
  const data = getConversation(id)
  if (!data) throw new Error('That conversation no longer exists')
  const when = new Date(data.conversation.createdAt).toLocaleString('en-GB')
  const lines = [`# ${data.conversation.title}`, '', `*Saved from Amber, conversation started ${when}*`, '']
  for (const m of data.messages) {
    if (!m.content) continue
    lines.push(m.role === 'user' ? `**You:** ${m.content}` : `**Amber:** ${m.content}`, '')
  }
  return createNote(data.conversation.title, lines.join('\n'))
}
