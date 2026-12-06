import { create } from 'zustand'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type {
  AgentPreset,
  AppInfo,
  ChatMessage,
  ChatTarget,
  DocumentInput,
  ImageInput,
  Memory,
  OllamaInstallProgress,
  RewriteStyle,
  AmberEvent,
  ScreenId,
  Settings,
  SettingsPatch,
  StatusInfo,
} from '@shared/types'

interface Streaming {
  conversationId: string
  messageId: string
  content: string
  reasoning: string
}

/** A picture waiting to go with the next message, with a preview for the message box. */
export interface PendingImage extends ImageInput {
  id: string
  preview: string
}

export const MAX_PENDING_IMAGES = 4

interface AmberState {
  /** False until the stored settings have been loaded; the UI waits so it never shows stale values. */
  ready: boolean
  /** Set when start-up failed, so the window explains itself instead of staying blank. */
  startupError: string | null
  screen: ScreenId
  settings: Settings
  appInfo: AppInfo | null
  status: StatusInfo | null
  presets: AgentPreset[]

  conversationId: string | null
  conversationTitle: string | null
  /** The project the open (or about to start) conversation belongs to. */
  projectId: string | null
  messages: ChatMessage[]
  streaming: Streaming | null
  /** A line such as "Searching the web…" while the reply is being prepared. */
  activity: string | null
  target: ChatTarget
  lastMemory: Memory | null
  /** Documents waiting to go with the next message (read on this PC). */
  pendingDocuments: DocumentInput[]
  /** Pictures waiting to go with the next message (resized on this PC). */
  pendingImages: PendingImage[]
  /** Look things up on the web for each message while this is on. */
  webSearch: boolean
  /** Study mode: Amber teaches step by step and quizzes instead of handing over answers. */
  study: boolean
  /** The open chat is temporary: kept in memory only, without memories, forgotten when you leave it. */
  temporary: boolean
  /** A message to scroll to once the chat is shown (from the Starred view). */
  focusMessageId: string | null
  /** Bumped whenever the conversation list may have changed. */
  historyVersion: number
  installProgress: OllamaInstallProgress | null

  attachDocument(doc: DocumentInput): void
  detachDocument(name: string): void
  attachImage(image: PendingImage): void
  detachImage(id: string): void
  setWebSearch(on: boolean): void
  setStudy(on: boolean): void
  /** Only for a new, empty chat. A temporary chat is always answered by Amber, never Hermes. */
  setTemporary(on: boolean): void
  setScreen(screen: ScreenId): void
  /** A job to show when the Command Center opens (from Overview, Approvals or Audit). */
  focusJobId: string | null
  openJob(id: string): void
  /** Loads settings and app info from the main process once at start-up. */
  init(): Promise<void>
  /** Saves a settings patch and keeps the UI in sync with what was actually stored. */
  updateSettings(patch: SettingsPatch): Promise<void>
  setTarget(target: ChatTarget): void
  newConversation(projectId?: string | null): void
  openConversation(id: string, focusMessageId?: string): Promise<void>
  toggleStar(messageId: string): Promise<void>
  send(text: string, via?: 'text' | 'voice'): Promise<void>
  stop(): Promise<void>
  regenerate(): Promise<void>
  /** Adds a new version of one of your messages and answers it. */
  editMessage(messageId: string, text: string): Promise<void>
  /** Shows another version of a message. */
  showVersion(messageId: string): Promise<void>
  /** Writes a new version of a reply: shorter, simpler, more detail, Hindi or English. */
  rewrite(messageId: string, style: RewriteStyle): Promise<void>
}

/** Leaving a temporary chat forgets it in the main process too. */
function leaveTemporary(): void {
  const { temporary, conversationId } = useStore.getState()
  if (temporary && conversationId) void window.amber.chat.discard(conversationId).catch(() => undefined)
}

const eventListeners = new Set<(event: AmberEvent) => void>()
/** Lets non-store modules (voice) react to the same event stream without a second IPC listener. */
export function onAmberEvent(listener: (event: AmberEvent) => void): () => void {
  eventListeners.add(listener)
  return () => eventListeners.delete(listener)
}

export const useStore = create<AmberState>((set, get) => ({
  ready: false,
  startupError: null,
  screen: 'jobs',
  settings: DEFAULT_SETTINGS,
  appInfo: null,
  status: null,
  presets: [],
  conversationId: null,
  conversationTitle: null,
  projectId: null,
  messages: [],
  streaming: null,
  activity: null,
  target: 'amber',
  lastMemory: null,
  pendingDocuments: [],
  pendingImages: [],
  webSearch: false,
  study: false,
  temporary: false,
  focusMessageId: null,
  historyVersion: 0,
  installProgress: null,

  setScreen: (screen) => set({ screen }),
  focusJobId: null,
  openJob: (id) => set({ screen: 'jobs', focusJobId: id }),
  attachDocument: (doc) =>
    set((s) => ({ pendingDocuments: [...s.pendingDocuments.filter((d) => d.name !== doc.name), doc].slice(-5) })),
  detachDocument: (name) => set((s) => ({ pendingDocuments: s.pendingDocuments.filter((d) => d.name !== name) })),
  attachImage: (image) => set((s) => ({ pendingImages: [...s.pendingImages, image].slice(-MAX_PENDING_IMAGES) })),
  detachImage: (id) => set((s) => ({ pendingImages: s.pendingImages.filter((i) => i.id !== id) })),
  setWebSearch: (on) => set({ webSearch: on }),
  setStudy: (on) => set({ study: on }),
  setTemporary: (on) => {
    if (get().conversationId) return
    set(on ? { temporary: true, target: 'amber' } : { temporary: false })
  },

  init: async () => {
    try {
      window.amber.events.on((event) => {
        handleEvent(event)
        for (const listener of eventListeners) listener(event)
      })
      const [settings, appInfo, presets] = await Promise.all([
        window.amber.settings.get(),
        window.amber.app.info(),
        window.amber.chat.presets(),
      ])
      set({ settings, appInfo, presets, ready: true })
      void window.amber.status.get().then((status) => set({ status }))
    } catch (error) {
      set({ startupError: error instanceof Error ? error.message : String(error) })
    }
  },

  updateSettings: async (patch) => {
    const settings = await window.amber.settings.set(patch)
    set({ settings })
  },

  setTarget: (target) => set({ target }),

  newConversation: (projectId = null) => {
    leaveTemporary()
    set({ conversationId: null, conversationTitle: null, projectId, messages: [], streaming: null, lastMemory: null, activity: null, temporary: false, focusMessageId: null })
  },

  openConversation: async (id, focusMessageId) => {
    const data = await window.amber.chat.get(id)
    if (!data) return
    // A starred reply on a version that isn't shown: show that version.
    if (focusMessageId && !data.messages.some((m) => m.id === focusMessageId)) {
      data.messages = await window.amber.chat.showVersion(id, focusMessageId)
    }
    if (get().conversationId !== id) leaveTemporary()
    set({
      temporary: false,
      focusMessageId: focusMessageId ?? null,
      conversationId: id,
      conversationTitle: data.conversation.title,
      projectId: data.conversation.projectId,
      messages: data.messages,
      streaming: null,
      lastMemory: null,
      activity: null,
      screen: 'chat',
    })
  },

  toggleStar: async (messageId) => {
    const message = get().messages.find((m) => m.id === messageId)
    if (!message) return
    await window.amber.chat.star(messageId, !message.starred)
    set((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? { ...m, starred: !message.starred } : m)) }))
  },

  send: async (text, via = 'text') => {
    const { conversationId, target, streaming, pendingDocuments, pendingImages, webSearch, study, projectId, temporary } = get()
    if (streaming) return
    const amber = target === 'amber'
    const documents = amber ? pendingDocuments : []
    const images = amber ? pendingImages.map(({ name, mime, data }) => ({ name, mime, data })) : []
    const result = await window.amber.chat.send({
      conversationId,
      text,
      via,
      target,
      documents,
      images,
      webSearch: amber && webSearch,
      study: amber && study,
      projectId,
      temporary,
    })
    if (documents.length) set({ pendingDocuments: [] })
    if (images.length) set({ pendingImages: [] })
    const early = takeEarly(result.assistantId)
    const memory = earlyMemories.get(result.conversationId) ?? null
    earlyMemories.delete(result.conversationId)
    set((s) => {
      const base = s.conversationId === result.conversationId ? [...s.messages, result.userMessage] : [result.userMessage]
      return {
        conversationId: result.conversationId,
        conversationTitle: result.title,
        messages: early.done ? [...base, early.done] : base,
        streaming: early.done ? null : { conversationId: result.conversationId, messageId: result.assistantId, content: early.tokens, reasoning: early.reasoning },
        lastMemory: memory,
        historyVersion: s.historyVersion + 1,
      }
    })
  },

  stop: async () => {
    const { streaming } = get()
    if (streaming) await window.amber.chat.stop(streaming.conversationId)
  },

  regenerate: async () => {
    const { conversationId, streaming, messages, webSearch, study } = get()
    if (!conversationId || streaming) return
    const { assistantId } = await window.amber.chat.regenerate(conversationId, { webSearch, study })
    const lastUser = messages.map((m) => m.role).lastIndexOf('user')
    const early = takeEarly(assistantId)
    const kept = messages.slice(0, lastUser + 1)
    set({
      messages: early.done ? [...kept, early.done] : kept,
      streaming: early.done ? null : { conversationId, messageId: assistantId, content: early.tokens, reasoning: early.reasoning },
    })
  },

  editMessage: async (messageId, text) => {
    const { conversationId, streaming, webSearch, study } = get()
    if (!conversationId || streaming) return
    const { assistantId, messages } = await window.amber.chat.edit(conversationId, messageId, text, { webSearch, study })
    const early = takeEarly(assistantId)
    set({
      messages: early.done ? [...messages, early.done] : messages,
      streaming: early.done ? null : { conversationId, messageId: assistantId, content: early.tokens, reasoning: early.reasoning },
      historyVersion: get().historyVersion + 1,
    })
  },

  rewrite: async (messageId, style) => {
    const { conversationId, streaming } = get()
    if (!conversationId || streaming) return
    const { assistantId, messages } = await window.amber.chat.rewrite(conversationId, messageId, style)
    const early = takeEarly(assistantId)
    set({
      messages: early.done ? [...messages, early.done] : messages,
      streaming: early.done ? null : { conversationId, messageId: assistantId, content: early.tokens, reasoning: early.reasoning },
      lastMemory: null,
    })
  },

  showVersion: async (messageId) => {
    const { conversationId, streaming } = get()
    if (!conversationId || streaming) return
    const messages = await window.amber.chat.showVersion(conversationId, messageId)
    set({ messages, lastMemory: null })
  },
}))

/**
 * Tokens (or even the finished reply) can arrive before chat.send resolves and tells the
 * renderer which message id to expect. They are parked here instead of being lost.
 */
interface Early {
  tokens: string
  reasoning: string
  done: ChatMessage | null
}
const earlyReplies = new Map<string, Early>()
const earlyMemories = new Map<string, Memory>()

function takeEarly(messageId: string): Early {
  const entry = earlyReplies.get(messageId) ?? { tokens: '', reasoning: '', done: null }
  earlyReplies.delete(messageId)
  return entry
}

function park(messageId: string): Early {
  let entry = earlyReplies.get(messageId)
  if (!entry) {
    entry = { tokens: '', reasoning: '', done: null }
    earlyReplies.set(messageId, entry)
    // Replies for other windows or conversations are never claimed; forget them after a while.
    setTimeout(() => earlyReplies.delete(messageId), 60_000)
  }
  return entry
}

function handleEvent(event: AmberEvent): void {
  const set = useStore.setState
  switch (event.type) {
    case 'chat:token': {
      const s = useStore.getState()
      if (s.streaming && s.streaming.messageId === event.messageId) {
        set({
          streaming: event.reasoning
            ? { ...s.streaming, reasoning: s.streaming.reasoning + event.token }
            : { ...s.streaming, content: s.streaming.content + event.token },
        })
      } else if (event.reasoning) park(event.messageId).reasoning += event.token
      else park(event.messageId).tokens += event.token
      break
    }
    case 'chat:activity':
      set((s) => (s.conversationId === event.conversationId || s.streaming?.conversationId === event.conversationId || event.text === null ? { activity: event.text } : {}))
      break
    case 'chat:done':
      set((s) => {
        if (s.streaming?.messageId !== event.message.id && !s.messages.some((m) => m.id === event.message.id)) {
          park(event.message.id).done = event.message
        }
        if (s.conversationId !== event.conversationId || s.streaming?.messageId !== event.message.id) {
          return { historyVersion: s.historyVersion + 1 }
        }
        const without = s.messages.filter((m) => m.id !== event.message.id)
        return {
          messages: [...without, event.message],
          streaming: s.streaming?.messageId === event.message.id ? null : s.streaming,
          activity: null,
          historyVersion: s.historyVersion + 1,
        }
      })
      break
    case 'chat:memory':
      // For a brand-new conversation this can arrive before chat.send has returned its id.
      if (useStore.getState().conversationId === event.conversationId) set({ lastMemory: event.memory })
      else {
        earlyMemories.set(event.conversationId, event.memory)
        setTimeout(() => earlyMemories.delete(event.conversationId), 60_000)
      }
      break
    case 'open-conversation':
      void useStore.getState().openConversation(event.id)
      break
    case 'ollama:install':
      set({ installProgress: event.progress })
      break
    case 'status':
      set({ status: event.status })
      break
    case 'settings':
      set({ settings: event.settings })
      break
    default:
      break
  }
}
