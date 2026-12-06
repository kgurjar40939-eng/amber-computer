// Contracts shared by the main process, the preload script and the renderer.
import type { AuditView, DayResult, FileCheckView, JobOptions, JobSummary, JobView, LiveStatus, MemoryFact, Overview, PendingApproval, SpecialistInfo } from './jobs'

export type ScreenId =
  | 'jobs'
  | 'overview'
  | 'live'
  | 'approvals'
  | 'audit'
  | 'chat'
  | 'history'
  | 'projects'
  | 'models'
  | 'providers'
  | 'voice'
  | 'agents'
  | 'hermes'
  | 'obsidian'
  | 'memory'
  | 'automation'
  | 'files'
  | 'settings'
  | 'privacy'
  | 'about'
  | 'help'

export interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized: boolean
}

// ---------------------------------------------------------------- AI

export type AiMode = 'local' | 'cloud' | 'hybrid'
export type CloudProviderId = 'openrouter' | 'gemini' | 'groq' | 'deepseek' | 'openai' | 'anthropic'
export type ProviderId = 'ollama' | CloudProviderId
/** local-free and free-confirmed pass ZERO-COST; paid and unknown never do. */
export type CostClass = 'local-free' | 'free-confirmed' | 'paid' | 'unknown'
/** Who answers in the chat: Amber's own router, or the Hermes agent. */
export type ChatTarget = 'amber' | 'hermes'

export interface ProviderSettings {
  enabled: boolean
  /** You confirmed the account has no billing / is on the free plan (Gemini, Groq). */
  freeConfirmed: boolean
  model: string
}

export type VoiceLanguage = 'auto' | 'en' | 'hi'

export interface Settings {
  /** Hide to the tray instead of quitting when the window is closed. */
  closeToTray: boolean
  /** Light (default) or dark interface. */
  theme: 'light' | 'dark'
  /** Start Amber when you sign in to Windows (installed app only). */
  launchAtLogin: boolean
  notifications: boolean
  sidebarCollapsed: boolean
  window: WindowState
  ai: {
    mode: AiMode
    zeroCost: boolean
    ollamaUrl: string
    localModel: string
    /** Context window passed to Ollama. Small by default to keep a CPU-only laptop responsive. */
    numCtx: number
    cloudProvider: CloudProviderId | null
    /** Obsidian notes may go to a cloud provider. Off by default. */
    allowCloudForPrivate: boolean
    preset: string
    /** For models that can think before answering: show their reasoning ('on') or skip it ('off'). */
    thinking: 'on' | 'off'
  }
  providers: Record<CloudProviderId, ProviderSettings>
  memory: { enabled: boolean }
  obsidian: {
    vaultPath: string | null
    exclusions: string[]
    readOnly: boolean
    /** Look up relevant notes for every chat message. */
    useInChat: boolean
  }
  voice: {
    language: VoiceLanguage
    ttsVoice: string
    rate: number
    volume: number
    speakReplies: boolean
    /** Full duplex: your voice stops Amber mid-sentence. Best with headphones. */
    interruptBySpeaking: boolean
  }
  hermes: {
    /** Keep Hermes's data under Amber's folder so your own Hermes setup is never touched. */
    isolatedHome: boolean
    port: number
  }
  files: {
    /** Folders you granted. The file assistant and automation never reach outside them. */
    grants: string[]
  }
  automation: {
    /** The global switch. Off by default; nothing can run while it is off. */
    enabled: boolean
  }
  profile: {
    /** Your own instructions, added to every conversation. */
    instructions: string
  }
  /** Global shortcut that opens the quick chat window, or 'off'. */
  quick: { hotkey: QuickHotkey }
  web: { provider: WebProvider }
  /** False until the first-run welcome has been completed or skipped. */
  onboarded: boolean
}

export type QuickHotkey = 'Ctrl+Alt+Space' | 'Alt+Space' | 'Ctrl+Shift+Space' | 'off'
/** duckduckgo: no account needed. tavily: a free API key, more reliable results. */
export type WebProvider = 'duckduckgo' | 'tavily'

export interface AppInfo {
  version: string
  electron: string
  chromium: string
  node: string
  dataDir: string
  packaged: boolean
}

export interface HardwareInfo {
  cpu: string
  /** Physical cores when Windows reports them, otherwise null. */
  cores: number | null
  threads: number
  ramTotalBytes: number
  ramFreeBytes: number
  diskFreeBytes: number
  gpu: string | null
}

export interface Diagnostics {
  database: {
    ok: boolean
    sqliteVersion: string | null
    fts5: boolean
    error?: string
  }
}

export interface StatusInfo {
  paused: boolean
  mode: AiMode
  provider: ProviderId
  model: string
  cost: CostClass
  /** Set when hybrid mode fell back to local, e.g. "OpenRouter free quota exhausted". */
  fallbackReason: string | null
  ollama: 'running' | 'stopped' | 'not-installed'
  voice: 'off' | 'listening' | 'not-installed' | 'loading'
  hermes: 'running' | 'stopped' | 'not-installed'
}

export interface ActivityEntry {
  id: number
  at: number
  kind: string
  detail: string
}

// ---------------------------------------------------------------- Chat

export interface SourceRef {
  /** note: an Obsidian note · web: a web page · doc: a passage of an attached document. */
  kind?: 'note' | 'web' | 'doc'
  /** Note path, web address, or document name. */
  path: string
  title: string
  /** Note heading, or a document location such as "p. 4" or "slide 2". */
  heading: string | null
  vault: string | null
  url?: string
}

/** One part of a document with its real location: a PDF page, a slide, a block of sheet rows… */
export interface DocumentSection {
  /** Ordinal used for ordering (page, slide or sheet number, or a running section number). */
  page: number
  location: string
  text: string
}

export interface ExtractedDocument {
  kind: import('./documents').DocumentKind
  /** Pages, slides, sheets, sections, rows or lines. */
  unitCount: number
  sections: DocumentSection[]
}

/** A document attached to a message: read on this PC; only its text is stored. */
export interface DocumentInput extends ExtractedDocument {
  name: string
}

export interface Project {
  id: string
  name: string
  instructions: string
  createdAt: number
  updatedAt: number
  conversationCount: number
  documents: ProjectDocument[]
}

export interface ProjectDocument {
  id: string
  name: string
  kind: import('./documents').DocumentKind
  unitCount: number
  createdAt: number
}

export interface OllamaInstallProgress {
  phase: 'idle' | 'resolving' | 'downloading' | 'verifying' | 'installing' | 'starting' | 'done' | 'failed' | 'cancelled'
  version: string | null
  receivedBytes: number
  totalBytes: number | null
  message: string | null
}

export interface ChatMessage {
  id: string
  conversationId: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  provider: string | null
  model: string | null
  via: 'text' | 'voice'
  target: ChatTarget
  error: string | null
  sources: SourceRef[]
  memoriesUsed: number
  /** Names of documents attached to this message (user messages only). */
  attachments: string[]
  /** Ids of pictures attached to this message (user messages only); load one with chat.image. */
  images: string[]
  /** What a thinking model reasoned before answering (assistant messages only). */
  reasoning: string
  /** You starred this reply (assistant messages only). */
  starred: boolean
  /** The message this one follows (null for the first message). */
  parentId: string | null
  /** This message and its other versions, oldest first; more than one when it was edited or rewritten. */
  versionIds: string[]
}

/** A starred reply, as listed in the Starred view on the Chats page. */
export interface StarredReply {
  messageId: string
  conversationId: string
  conversationTitle: string
  /** The start of the reply as plain text. */
  snippet: string
  starredAt: number
}

export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
  projectId: string | null
  /** When you pinned it to the top of the list, or null. */
  pinnedAt: number | null
  /** Its tags, by name. */
  tags: Tag[]
  /** When you archived it, or null. Archived chats are left out of Recents and the main list. */
  archivedAt: number | null
}

/** A label on chats, such as "Physics" or "Job". chatCount is only filled in by tags.list. */
export interface Tag {
  id: string
  name: string
  chatCount?: number
}

/** Narrows the chat list on the Chats page. Empty fields mean "any". */
export interface ChatFilter {
  /** Show only archived chats instead of the others. */
  archived?: boolean
  tagId?: string | null
  /** When the chat was last used: today, in the last 7 or 30 days, or longer ago. */
  date?: ChatDateFilter | null
  /** Chats with at least one reply from this model. */
  model?: string | null
  projectId?: string | null
  /** Chats with documents or pictures attached. */
  has?: 'documents' | 'pictures' | null
}

export type ChatDateFilter = 'today' | 'week' | 'month' | 'older'

export interface SendRequest {
  conversationId: string | null
  text: string
  via: 'text' | 'voice'
  target: ChatTarget
  /** Documents read on this PC, attached to this message. */
  documents?: DocumentInput[]
  /** Look the question up on the web first and cite the pages. */
  webSearch?: boolean
  /** Study mode: Amber teaches step by step and quizzes instead of handing over answers. */
  study?: boolean
  /** Pictures attached to this message (a photo of a question, a screenshot, a diagram). */
  images?: ImageInput[]
  /** For a new conversation: the project it belongs to. */
  projectId?: string | null
  /** For a new conversation: keep it in memory only, without memories, and forget it when you leave. */
  temporary?: boolean
  /** Compare two models: after the usual answer, this model answers the same question too. */
  compareWith?: PickedModel | null
}

/** A model you chose yourself: a local one, or an online service with its model. */
export interface PickedModel {
  provider: ProviderId
  model: string
  /** As shown to you, such as "mistral-nemo:12b" or "OpenRouter". */
  label: string
}

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

/** A picture as the window sends it: already resized on this PC. */
export interface ImageInput {
  name: string
  mime: ImageMime
  /** Base64 without the data: prefix. */
  data: string
}

/** The ways a reply can be rewritten from the menu under it. */
export type RewriteStyle = 'shorter' | 'simpler' | 'detail' | 'hindi' | 'english'

/** Choices that apply to one answer, sent again when you retry or edit. */
export interface AnswerOptions {
  webSearch?: boolean
  study?: boolean
}

export interface SendResult {
  conversationId: string
  /** The conversation's title (set from the first message). */
  title: string
  userMessage: ChatMessage
  assistantId: string
  /** When comparing: the id of the second model's answer, which follows the first. */
  compareId: string | null
}

export interface AgentPreset {
  id: string
  name: string
  description: string
  systemPrompt: string
}

/** A prompt you use often. Typing "/" in the message box lists them. */
export interface SavedPrompt {
  id: string
  title: string
  /** The prompt itself. Words in {curly brackets} are blanks to fill in. */
  text: string
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------- Models

export interface InstalledModel {
  name: string
  sizeBytes: number
  family: string | null
  parameters: string | null
  quantization: string | null
  modifiedAt: string | null
  running: boolean
}

export interface OllamaStatus {
  installed: boolean
  running: boolean
  version: string | null
  /** True when Amber itself started `ollama serve` and will stop it on exit. */
  startedByAmber: boolean
  models: InstalledModel[]
}

export interface CatalogEntry {
  name: string
  downloadBytes: number
  context: string
  capabilities: string[]
  note: string
  fit: 'good' | 'slower' | 'not-recommended'
}

export interface ModelDetails {
  name: string
  family: string | null
  parameters: string | null
  quantization: string | null
  contextLength: number | null
  capabilities: string[]
  license: string | null
}

// ---------------------------------------------------------------- Cloud providers

export interface ProviderInfo {
  id: CloudProviderId
  name: string
  hasKey: boolean
  enabled: boolean
  freeConfirmed: boolean
  model: string
  cost: CostClass
  costNote: string
  /** Gemini and Groq need your confirmation that the account is free before ZERO-COST lets them through. */
  needsFreeConfirmation: boolean
  state: { flag: 'ok' | 'exhausted' | 'paid-required' | 'error'; detail: string | null; resetAt: number | null }
}

export interface CloudModel {
  id: string
  free: boolean
}

export interface ProviderTest {
  ok: boolean
  detail: string
}

// ---------------------------------------------------------------- Memory

export type MemoryCategory = 'profile' | 'preference' | 'project' | 'fact'

export interface Memory {
  id: number
  text: string
  category: MemoryCategory
  pinned: boolean
  sourceConversationId: string | null
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------- Obsidian

export interface KnownVault {
  path: string
  name: string
}

export interface VaultStatus {
  connected: boolean
  path: string | null
  name: string | null
  notes: number
  chunks: number
  indexing: boolean
  lastIndexedAt: number | null
  error: string | null
}

export interface NoteHit {
  path: string
  title: string
  heading: string | null
  snippet: string
}

// ---------------------------------------------------------------- Voice

export interface VoicePack {
  id: string
  name: string
  sizeBytes: number
  license: string
  installed: boolean
}

export interface VoiceStatus {
  engineInstalled: boolean
  installing: boolean
  installProgress: string | null
  packs: VoicePack[]
  listening: boolean
  error: string | null
}

// ---------------------------------------------------------------- Hermes

export interface HermesStatus {
  installed: boolean
  executable: string | null
  version: string | null
  running: boolean
  startedByAmber: boolean
  home: string
  apiUrl: string
  gatewayUrl: string | null
  error: string | null
  installCommand: string
}

export interface HermesMemory {
  memory: string
  user: string
}

// ---------------------------------------------------------------- Files and automation

export interface FileEntry {
  name: string
  path: string
  kind: 'folder' | 'text' | 'pdf'
  sizeBytes: number
  modifiedAt: number
}

export interface FileContent {
  path: string
  name: string
  kind: 'text' | 'pdf'
  text: string
  pages: number | null
  /** True when only the first part of a very long file was read. */
  truncated: boolean
}

export type AutomationStepType = 'run_command' | 'open_url' | 'open_path' | 'write_file' | 'notify'

export interface AutomationStep {
  id: string
  type: AutomationStepType
  /** Why the model proposed this step, in its words. */
  why: string
  /** run_command: the exact PowerShell command. */
  command?: string
  /** run_command: the folder it runs in (must be granted). */
  cwd?: string
  url?: string
  /** open_path / write_file: an absolute path inside a granted folder. */
  path?: string
  content?: string
  message?: string
  /** Set when Amber will refuse this step, with the reason. */
  blocked: string | null
}

export interface StepResult {
  ok: boolean
  output: string
  durationMs: number
}

export interface CodingAgent {
  id: 'claude' | 'codex' | 'opencode'
  name: string
  installed: boolean
  executable: string | null
  note: string
}

// ---------------------------------------------------------------- Events (main → renderer)

export type AmberEvent =
  | { type: 'chat:token'; conversationId: string; messageId: string; token: string; reasoning?: boolean }
  /** A status line while preparing a reply, e.g. "Searching the web…". Null clears it. */
  | { type: 'chat:activity'; conversationId: string; text: string | null }
  | { type: 'open-conversation'; id: string }
  | { type: 'ollama:install'; progress: OllamaInstallProgress }
  | { type: 'chat:done'; conversationId: string; message: ChatMessage }
  | { type: 'chat:memory'; conversationId: string; memory: Memory }
  | { type: 'status'; status: StatusInfo }
  /** Sent after every settings change, including ones the main process makes itself. */
  | { type: 'settings'; settings: Settings }
  | { type: 'models:pull'; name: string; status: string; completed: number | null; total: number | null; done: boolean; error: string | null }
  | { type: 'obsidian:index'; status: VaultStatus }
  | { type: 'voice:status'; status: VoiceStatus }
  | { type: 'voice:speech'; speaking: boolean }
  | { type: 'voice:transcript'; text: string }
  | { type: 'voice:level'; level: number }
  | { type: 'hermes:status'; status: HermesStatus }
  | { type: 'files:summary'; path: string; done: number; total: number; partial: string | null }
  /** A job changed (a step was saved, it finished or it is waiting). The Jobs screen reloads it. */
  | { type: 'jobs:update'; jobId: string }
  /** The live monitor checked a delivery, or was started or stopped. */
  | { type: 'live:update'; status: LiveStatus }

// ---------------------------------------------------------------- The renderer's API

export interface AmberApi {
  /** Amber's jobs: the agent core runs in the main process (src/agent). */
  jobs: {
    list(): Promise<JobSummary[]>
    get(id: string): Promise<JobView | null>
    /** Starts a job from a goal in plain English, with optional attached files (paths on this PC) and options. */
    start(goal: string, attachments: string[], options?: Partial<JobOptions>): Promise<JobSummary>
    /** Approves the plan of a plan-only job, with an optional note for the agent. */
    approvePlan(jobId: string, note?: string): Promise<JobView>
    /** Every approval waiting for a person, across jobs. */
    approvals(): Promise<PendingApproval[]>
    /** The audit log (all jobs, or one) and whether its hash chain is intact. */
    audit(jobId?: string): Promise<AuditView>
    /** Counts with their sources, and recent activity. */
    overview(): Promise<Overview>
    /** Why a file cannot be attached, or null when it can (checked before a job starts). */
    checkFile(path: string): Promise<string | null>
    /** Whether Gemini or Groq keys are available (saved in Settings or in .env). */
    keysStatus(): Promise<{ gemini: boolean; groq: boolean }>
    /** Approve or reject; a note with a rejection asks the agent for changes. */
    decide(approvalId: number, approve: boolean, note?: string): Promise<JobView>
    answer(jobId: string, answer: string): Promise<JobView>
    nextDay(): Promise<DayResult>
    today(): Promise<{ today: string; day: number }>
    specialists(): Promise<SpecialistInfo[]>
    memory(): Promise<MemoryFact[]>
    /** Opens a file picker for a site photo or document; null if cancelled. */
    pickFile(): Promise<string | null>
    /** Deletes a job (not while it is working on a step). */
    remove(jobId: string): Promise<{ deleted: string }>
    /** Saves a job as Markdown or JSON where the user chooses; the saved path, or null if cancelled. */
    exportJob(jobId: string, format: 'md' | 'json'): Promise<string | null>
    /** Asks for confirmation, deletes every job and puts the sample project back to day 1. False if cancelled. */
    resetSample(): Promise<boolean>
    /** Opens the sample project's folder (the test dataset) in File Explorer. */
    openProject(): Promise<void>
    /** Asks, then replaces all jobs with a recorded real run (demo data). False if cancelled. */
    loadDemo(): Promise<boolean>
  }
  /** The live monitor of simulated site deliveries. */
  live: {
    start(speed?: LiveStatus['speed']): Promise<LiveStatus>
    stop(): Promise<LiveStatus>
    restart(): Promise<LiveStatus>
    status(): Promise<LiveStatus>
    /** Picks a CSV of deliveries (or checks the bundled sample) and checks every row. Null if cancelled. */
    checkFile(sample?: boolean): Promise<FileCheckView | null>
    /** Saves the flagged rows of the last checked file as CSV; the path, or null if cancelled. */
    saveFlagged(): Promise<string | null>
  }
  app: {
    info(): Promise<AppInfo>
    openDataDir(): Promise<void>
    /** Asks for confirmation, deletes every Amber file and relaunches. Resolves false if cancelled. */
    deleteAllData(): Promise<boolean>
    notifyTest(): Promise<void>
    /** Opens http(s) and obsidian:// links outside Amber. */
    openExternal(url: string): Promise<void>
    activity(limit: number): Promise<ActivityEntry[]>
    /** Used only by the hidden page that lays out a chat for PDF export. */
    printReady(): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: SettingsPatch): Promise<Settings>
  }
  system: {
    hardware(): Promise<HardwareInfo>
    diagnostics(): Promise<Diagnostics>
  }
  status: {
    get(): Promise<StatusInfo>
    setPaused(paused: boolean): Promise<StatusInfo>
  }
  chat: {
    list(query: string, filter?: ChatFilter): Promise<Conversation[]>
    get(id: string): Promise<{ conversation: Conversation; messages: ChatMessage[] } | null>
    send(request: SendRequest): Promise<SendResult>
    stop(conversationId: string): Promise<void>
    regenerate(conversationId: string, options?: AnswerOptions): Promise<{ assistantId: string }>
    /** Adds a new version of one of your messages and answers it; the old version and what followed it are kept. */
    edit(conversationId: string, messageId: string, text: string, options?: AnswerOptions): Promise<{ assistantId: string; messages: ChatMessage[] }>
    /** Writes a new version of one of Amber's replies (shorter, simpler, more detail, Hindi or English). */
    rewrite(conversationId: string, messageId: string, style: RewriteStyle): Promise<{ assistantId: string; messages: ChatMessage[] }>
    /** Shows another version of a message (and the newest line of the chat that follows it). */
    showVersion(conversationId: string, messageId: string): Promise<ChatMessage[]>
    /** After comparing two models: keeps one answer and deletes the other. */
    keepVersion(conversationId: string, keepId: string, discardId: string): Promise<ChatMessage[]>
    /** A picture attached to a message, as a data: URL. */
    image(id: string): Promise<string>
    /** Asks where to save, then writes the chat as PDF, Word or Markdown. Null if cancelled. */
    exportChat(id: string): Promise<string | null>
    rename(id: string, title: string): Promise<void>
    remove(id: string): Promise<void>
    /** Forgets a temporary chat (does nothing for a saved one). */
    discard(id: string): Promise<void>
    /** Moves chats into a project, or out of any project (null). */
    moveToProject(ids: string[], projectId: string | null): Promise<void>
    /** Asks for a folder and writes one Markdown file per chat into it. Null if cancelled. */
    exportMany(ids: string[]): Promise<{ folder: string; count: number } | null>
    removeMany(ids: string[]): Promise<void>
    /** Archives chats (they stay searchable under Archived), or restores them. */
    archive(ids: string[], archived: boolean): Promise<void>
    /** Pins a chat to the top of Chats and Recents (up to ten), or unpins it. */
    pin(id: string, pinned: boolean): Promise<void>
    /** Stars or unstars one of Amber's replies. */
    star(messageId: string, starred: boolean): Promise<void>
    /** Starred replies, most recently starred first. */
    starred(): Promise<StarredReply[]>
    /** The models that have answered in your chats, for the model filter on Chats. */
    models(): Promise<string[]>
    removeAll(): Promise<void>
    saveToObsidian(id: string): Promise<string>
    presets(): Promise<AgentPreset[]>
  }
  models: {
    status(): Promise<OllamaStatus>
    start(): Promise<OllamaStatus>
    stop(): Promise<OllamaStatus>
    pull(name: string): Promise<void>
    cancelPull(name: string): Promise<void>
    remove(name: string): Promise<OllamaStatus>
    details(name: string): Promise<ModelDetails>
    catalog(): Promise<CatalogEntry[]>
    /** Generates a short reply and returns measured tokens per second. */
    benchmark(name: string): Promise<number>
  }
  providers: {
    list(): Promise<ProviderInfo[]>
    setKey(id: CloudProviderId, key: string | null): Promise<ProviderInfo[]>
    test(id: CloudProviderId): Promise<ProviderTest>
    models(id: CloudProviderId): Promise<CloudModel[]>
  }
  memory: {
    list(): Promise<Memory[]>
    add(text: string, category: MemoryCategory): Promise<Memory>
    update(id: number, patch: { text?: string; category?: MemoryCategory; pinned?: boolean }): Promise<Memory>
    remove(id: number): Promise<void>
    removeAll(): Promise<void>
  }
  obsidian: {
    knownVaults(): Promise<KnownVault[]>
    chooseVault(): Promise<VaultStatus>
    setVault(path: string | null): Promise<VaultStatus>
    status(): Promise<VaultStatus>
    reindex(): Promise<VaultStatus>
    search(query: string): Promise<NoteHit[]>
    open(path: string): Promise<void>
    createNote(title: string, body: string): Promise<string>
    appendDaily(text: string): Promise<void>
    clearIndex(): Promise<VaultStatus>
  }
  voice: {
    status(): Promise<VoiceStatus>
    install(): Promise<VoiceStatus>
    start(): Promise<VoiceStatus>
    stop(): Promise<VoiceStatus>
    /** 16 kHz mono samples from the microphone. Fire-and-forget. */
    audio(samples: Float32Array): void
    /** Pauses recognition while Amber itself is speaking (half duplex). */
    setMuted(muted: boolean): void
  }
  hermes: {
    status(): Promise<HermesStatus>
    start(): Promise<HermesStatus>
    stop(): Promise<HermesStatus>
    emergencyStop(): Promise<HermesStatus>
    memory(): Promise<HermesMemory>
    clearMemory(): Promise<HermesMemory>
    run(command: HermesCommand): Promise<string>
  }
  files: {
    /** Pass a path, or null to choose a folder in a dialog. Protected locations are refused. */
    addGrant(path: string | null): Promise<string[]>
    removeGrant(path: string): Promise<string[]>
    list(folder: string): Promise<FileEntry[]>
    read(path: string): Promise<FileContent>
    /** Summarises in pieces so long files fit a small context window. */
    summarise(path: string): Promise<string>
    /** Choose a file to attach to a chat message. Null if cancelled. */
    pick(): Promise<string | null>
    /** Reads a file in a granted folder into sections, ready to attach. */
    extract(path: string): Promise<ExtractedDocument>
    /** Where a dropped or picked file lives on disk (empty if unknown). */
    pathOf(file: File): string
  }
  documents: {
    /** Reads a PDF the user chose, page by page. Protected locations are refused. */
    extractPdf(path: string): Promise<ExtractedDocument>
  }
  projects: {
    list(): Promise<Project[]>
    create(name: string): Promise<Project>
    update(id: string, patch: { name?: string; instructions?: string }): Promise<Project>
    remove(id: string): Promise<void>
    addDocument(id: string, document: DocumentInput): Promise<Project>
    removeDocument(id: string, documentId: string): Promise<Project>
    conversations(id: string): Promise<Conversation[]>
  }
  quick: {
    hide(): void
    /** Shows the main window with this conversation open. */
    openInMain(conversationId: string): void
  }
  setup: {
    /** Downloads the official Ollama installer, verifies it and opens it. Progress arrives as events. */
    installOllama(): Promise<void>
    cancelInstall(): Promise<void>
  }
  web: {
    hasKey(): Promise<boolean>
    setKey(key: string | null): Promise<boolean>
  }
  automation: {
    /** Asks the model to propose steps. Nothing runs. */
    draft(task: string): Promise<AutomationStep[]>
    /** Runs one step you approved (possibly edited). Re-checked in the main process. */
    run(step: AutomationStep): Promise<StepResult>
    /** Emergency stop: cancels drafting and kills whatever is running. */
    stop(): Promise<void>
    check(step: AutomationStep): Promise<string | null>
  }
  agents: {
    codingAgents(): Promise<CodingAgent[]>
    /** Copies the prompt to the clipboard and opens the agent in a terminal in that folder. */
    handOff(id: CodingAgent['id'], folder: string, prompt: string): Promise<void>
  }
  tags: {
    list(): Promise<Tag[]>
    /** Adds a tag (made the first time it is used) to one or more chats. */
    apply(conversationIds: string[], name: string): Promise<Tag>
    unapply(conversationIds: string[], tagId: string): Promise<void>
    rename(tagId: string, name: string): Promise<Tag>
    /** Deletes the tag; the chats stay. */
    remove(tagId: string): Promise<void>
  }
  prompts: {
    list(): Promise<SavedPrompt[]>
    add(title: string, text: string): Promise<SavedPrompt>
    update(id: string, patch: { title?: string; text?: string }): Promise<SavedPrompt>
    remove(id: string): Promise<void>
  }
  events: {
    on(listener: (event: AmberEvent) => void): () => void
  }
}

export type HermesCommand = 'skills' | 'cron' | 'version' | 'doctor'

/** A settings change: top-level keys, with nested groups merged one level deep. */
export type SettingsPatch = {
  [K in keyof Settings]?: Settings[K] extends Record<string, unknown>
    ? K extends 'providers'
      ? { [P in CloudProviderId]?: Partial<ProviderSettings> }
      : Partial<Settings[K]>
    : Settings[K]
}

export const IPC = {
  appInfo: 'app:info',
  appOpenDataDir: 'app:openDataDir',
  appDeleteAllData: 'app:deleteAllData',
  appNotifyTest: 'app:notifyTest',
  appOpenExternal: 'app:openExternal',
  appActivity: 'app:activity',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  systemHardware: 'system:hardware',
  systemDiagnostics: 'system:diagnostics',
  statusGet: 'status:get',
  statusSetPaused: 'status:setPaused',
  chatList: 'chat:list',
  chatGet: 'chat:get',
  chatSend: 'chat:send',
  chatStop: 'chat:stop',
  chatRegenerate: 'chat:regenerate',
  chatRename: 'chat:rename',
  chatRemove: 'chat:remove',
  chatRemoveAll: 'chat:removeAll',
  chatSaveToObsidian: 'chat:saveToObsidian',
  chatPresets: 'chat:presets',
  modelsStatus: 'models:status',
  modelsStart: 'models:start',
  modelsStop: 'models:stop',
  modelsPull: 'models:pull',
  modelsCancelPull: 'models:cancelPull',
  modelsRemove: 'models:remove',
  modelsDetails: 'models:details',
  modelsCatalog: 'models:catalog',
  modelsBenchmark: 'models:benchmark',
  providersList: 'providers:list',
  providersSetKey: 'providers:setKey',
  providersTest: 'providers:test',
  providersModels: 'providers:models',
  memoryList: 'memory:list',
  memoryAdd: 'memory:add',
  memoryUpdate: 'memory:update',
  memoryRemove: 'memory:remove',
  memoryRemoveAll: 'memory:removeAll',
  obsidianKnownVaults: 'obsidian:knownVaults',
  obsidianChooseVault: 'obsidian:chooseVault',
  obsidianSetVault: 'obsidian:setVault',
  obsidianStatus: 'obsidian:status',
  obsidianReindex: 'obsidian:reindex',
  obsidianSearch: 'obsidian:search',
  obsidianOpen: 'obsidian:open',
  obsidianCreateNote: 'obsidian:createNote',
  obsidianAppendDaily: 'obsidian:appendDaily',
  obsidianClearIndex: 'obsidian:clearIndex',
  voiceStatus: 'voice:status',
  voiceInstall: 'voice:install',
  voiceStart: 'voice:start',
  voiceStop: 'voice:stop',
  voiceAudio: 'voice:audio',
  voiceMuted: 'voice:muted',
  hermesStatus: 'hermes:status',
  hermesStart: 'hermes:start',
  hermesStop: 'hermes:stop',
  hermesEmergencyStop: 'hermes:emergencyStop',
  hermesMemory: 'hermes:memory',
  hermesClearMemory: 'hermes:clearMemory',
  hermesRun: 'hermes:run',
  filesAddGrant: 'files:addGrant',
  filesRemoveGrant: 'files:removeGrant',
  filesList: 'files:list',
  filesRead: 'files:read',
  filesSummarise: 'files:summarise',
  filesPick: 'files:pick',
  automationDraft: 'automation:draft',
  automationRun: 'automation:run',
  automationStop: 'automation:stop',
  automationCheck: 'automation:check',
  agentsCoding: 'agents:coding',
  agentsHandOff: 'agents:handOff',
  chatEdit: 'chat:edit',
  chatShowVersion: 'chat:showVersion',
  chatRewrite: 'chat:rewrite',
  chatKeepVersion: 'chat:keepVersion',
  chatImage: 'chat:image',
  chatExport: 'chat:export',
  printReady: 'print:ready',
  filesExtract: 'files:extract',
  documentsExtractPdf: 'documents:extractPdf',
  projectsList: 'projects:list',
  projectsCreate: 'projects:create',
  projectsUpdate: 'projects:update',
  projectsRemove: 'projects:remove',
  projectsAddDocument: 'projects:addDocument',
  projectsRemoveDocument: 'projects:removeDocument',
  projectsConversations: 'projects:conversations',
  quickHide: 'quick:hide',
  quickOpenInMain: 'quick:openInMain',
  setupInstallOllama: 'setup:installOllama',
  setupCancelInstall: 'setup:cancelInstall',
  webHasKey: 'web:hasKey',
  webSetKey: 'web:setKey',
  chatDiscard: 'chat:discard',
  chatPin: 'chat:pin',
  chatArchive: 'chat:archive',
  chatModels: 'chat:models',
  chatMove: 'chat:move',
  chatExportMany: 'chat:exportMany',
  chatRemoveMany: 'chat:removeMany',
  chatStar: 'chat:star',
  chatStarred: 'chat:starred',
  tagsList: 'tags:list',
  tagsApply: 'tags:apply',
  tagsUnapply: 'tags:unapply',
  tagsRename: 'tags:rename',
  tagsRemove: 'tags:remove',
  promptsList: 'prompts:list',
  promptsAdd: 'prompts:add',
  promptsUpdate: 'prompts:update',
  promptsRemove: 'prompts:remove',
  jobsList: 'jobs:list',
  jobsGet: 'jobs:get',
  jobsStart: 'jobs:start',
  jobsDecide: 'jobs:decide',
  jobsAnswer: 'jobs:answer',
  jobsNextDay: 'jobs:nextDay',
  jobsToday: 'jobs:today',
  jobsSpecialists: 'jobs:specialists',
  jobsMemory: 'jobs:memory',
  jobsPickFile: 'jobs:pickFile',
  jobsApprovePlan: 'jobs:approvePlan',
  jobsApprovals: 'jobs:approvals',
  jobsAudit: 'jobs:audit',
  jobsOverview: 'jobs:overview',
  jobsCheckFile: 'jobs:checkFile',
  jobsKeysStatus: 'jobs:keysStatus',
  jobsDelete: 'jobs:delete',
  jobsExport: 'jobs:export',
  jobsResetSample: 'jobs:resetSample',
  jobsOpenProject: 'jobs:openProject',
  jobsLoadDemo: 'jobs:loadDemo',
  liveStart: 'live:start',
  liveStop: 'live:stop',
  liveRestart: 'live:restart',
  liveStatus: 'live:status',
  liveCheckFile: 'live:checkFile',
  liveSaveFlagged: 'live:saveFlagged',
  event: 'amber:event',
} as const

declare global {
  interface Window {
    amber: AmberApi
  }
}
