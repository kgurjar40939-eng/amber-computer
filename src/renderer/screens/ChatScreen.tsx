import {
  ArrowUp,
  AudioLines,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  EyeOff,
  FileText,
  Globe,
  GraduationCap,
  Lightbulb,
  Mic,
  NotebookPen,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Square,
  Star,
  Volume2,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react'
import { ACCEPTED_EXTENSIONS, describeDocument } from '@shared/documents'
import type { ChatMessage, InstalledModel, ProviderInfo, RewriteStyle, SourceRef } from '@shared/types'
import { DocumentCancelledError } from '../lib/documentErrors'
import { extractDocument } from '../lib/documents'
import { IMAGE_EXTENSIONS, isImageFile, readImage } from '../lib/images'
import { ChatImages } from '../components/ChatImages'
import { FindBar } from '../components/FindBar'
import { Markdown } from '../components/Markdown'
import { Menu, MenuDivider, MenuItem, MenuLabel } from '../components/Menu'
import { useSlashMenu } from '../components/SlashMenu'
import { Emblem, errorText, formatWhen, Switch } from '../components/ui'
import { MAX_PENDING_IMAGES, useStore } from '../store'
import { interrupt, speak, startDictation, startVoiceChat, stopVoiceChat, useVoice } from '../voice'

const SUGGESTIONS = ['Summarise the attached spec', 'Where does this submittal deviate?', 'Read the quantities on this delivery note', 'List every date in this document']
const REWRITES: [RewriteStyle, string][] = [
  ['shorter', 'Shorter'],
  ['simpler', 'Simpler'],
  ['detail', 'More detail'],
  ['hindi', 'In Hindi'],
  ['english', 'In English'],
]

const STUDY_SUGGESTIONS = ['Quiz me on my files', 'Explain step by step:…', 'Make flashcards from my files', 'Test me with 5 questions on…']

const PROVIDER_LABEL: Record<string, string> = {
  ollama: 'On this computer',
  hermes: 'Hermes',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  groq: 'Groq',
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
}

function greeting(): string {
  const h = new Date().getHours()
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function Sources({ sources }: { sources: SourceRef[] }) {
  if (!sources.length) return null
  return (
    <div className="message-sources" aria-label="Sources">
      {sources.map((s, i) => {
        if (s.kind === 'web') {
          return (
            <button key={`w${i}`} type="button" className="source-chip" title={s.url} onClick={() => void window.amber.app.openExternal(s.url ?? s.path)}>
              <Globe aria-hidden />
              <span className="source-host">{hostOf(s.url ?? s.path)}</span>
              <span className="source-title">{s.title}</span>
            </button>
          )
        }
        if (s.kind === 'doc') {
          return (
            <span key={`d${i}`} className="source-chip static" title={`${s.title}, ${s.heading ?? ''}`}>
              <FileText aria-hidden />
              <span>{s.title}</span>
              {s.heading ? <span className="muted">{s.heading}</span> : null}
            </span>
          )
        }
        return (
          <button
            key={`n${i}`}
            type="button"
            className="source-chip"
            title={`Open ${s.path} in Obsidian`}
            onClick={() => void window.amber.obsidian.open(s.path).catch(() => undefined)}
          >
            <BookOpen aria-hidden />
            {s.heading ? `${s.title} › ${s.heading}` : s.title}
          </button>
        )
      })}
    </div>
  )
}

function Reasoning({ text, live }: { text: string; live: boolean }) {
  if (!text.trim()) return null
  return (
    <details className="reasoning" open={live || undefined}>
      <summary>
        <Lightbulb aria-hidden /> {live ? 'Thinking…' : 'Reasoning'}
      </summary>
      <div className="reasoning-body selectable">{text.trim()}</div>
    </details>
  )
}

/** "‹ 2/3 ›" under a message that has more than one version. */
function Versions({ message, disabled, onShow }: { message: ChatMessage; disabled: boolean; onShow(id: string): void }) {
  const ids = message.versionIds
  if (ids.length < 2) return null
  const i = Math.max(0, ids.indexOf(message.id))
  return (
    <span className="versions" role="group" aria-label={`Version ${i + 1} of ${ids.length}`}>
      <button type="button" className="btn ghost icon" aria-label="Previous version" disabled={disabled || i === 0} onClick={() => onShow(ids[i - 1])}>
        <ChevronLeft aria-hidden />
      </button>
      <span className="versions-count">
        {i + 1}/{ids.length}
      </span>
      <button type="button" className="btn ghost icon" aria-label="Next version" disabled={disabled || i === ids.length - 1} onClick={() => onShow(ids[i + 1])}>
        <ChevronRight aria-hidden />
      </button>
    </span>
  )
}

function MessageView({
  message,
  isLast,
  busy,
  onRegenerate,
  onEdit,
  onStar,
  onShowVersion,
  onRewrite,
}: {
  message: ChatMessage
  isLast: boolean
  /** A reply is being written, so editing and switching versions wait. */
  busy: boolean
  onRegenerate(): void
  onEdit(): void
  /** Not offered in a temporary chat, which is never saved. */
  onStar?: () => void
  onShowVersion(id: string): void
  onRewrite(style: RewriteStyle): void
}) {
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(message.content)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  if (message.role === 'user') {
    return (
      <div className="message user" data-message-id={message.id}>
        {message.attachments.length > 0 && (
          <div className="message-sources" aria-label="Attached documents">
            {message.attachments.map((name) => (
              <span key={name} className="source-chip static">
                <FileText aria-hidden /> {name}
              </span>
            ))}
          </div>
        )}
        <ChatImages ids={message.images} />
        <div className="message-body">{message.content}</div>
        <div className="message-meta">
          {!busy && (
            <div className="message-actions">
              <button type="button" className="btn ghost icon" onClick={onEdit} aria-label="Edit message" title="Edit: your new version is answered, and this one is kept">
                <Pencil aria-hidden />
              </button>
            </div>
          )}
          <Versions message={message} disabled={busy} onShow={onShowVersion} />
          {message.via === 'voice' && <Mic size={12} aria-label="Spoken" />}
          {message.target === 'hermes' && <span>to Hermes</span>}
          <span>{formatWhen(message.createdAt)}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="message assistant" data-message-id={message.id}>
      <Reasoning text={message.reasoning} live={false} />
      {message.content ? (
        <div className="message-body">
          <Markdown text={message.content} />
        </div>
      ) : (
        !message.error && <div className="message-body muted">Stopped before replying.</div>
      )}
      {message.error && <div className={message.content ? 'message-note' : 'message-error'}>{message.error}</div>}
      <Sources sources={message.sources} />
      <div className="message-meta">
        <Versions message={message} disabled={busy} onShow={onShowVersion} />
        <div className="message-actions">
          {message.content && (
            <>
              <button type="button" className="btn ghost icon" onClick={() => void copy()} aria-label="Copy reply" title="Copy">
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              </button>
              <button type="button" className="btn ghost icon" onClick={() => speak(message.content)} aria-label="Read aloud" title="Read aloud">
                <Volume2 aria-hidden />
              </button>
              {!busy && (
                <Menu label="Rewrite" className="btn ghost icon" title="Rewrite: shorter, simpler, more detail, Hindi or English" button={<WandSparkles aria-hidden />}>
                  {(close) =>
                    REWRITES.map(([style, label]) => (
                      <MenuItem
                        key={style}
                        onSelect={() => {
                          close()
                          onRewrite(style)
                        }}
                      >
                        {label}
                      </MenuItem>
                    ))
                  }
                </Menu>
              )}
              {onStar && (
                <button
                  type="button"
                  className={`btn ghost icon star-btn${message.starred ? ' on' : ''}`}
                  onClick={onStar}
                  aria-label={message.starred ? 'Unstar reply' : 'Star reply'}
                  aria-pressed={message.starred}
                  title={message.starred ? 'Starred: find it on the Chats page' : 'Star this reply'}
                >
                  <Star aria-hidden />
                </button>
              )}
            </>
          )}
          {isLast && (
            <button type="button" className="btn ghost icon" onClick={onRegenerate} aria-label="Regenerate" title="Try again">
              <RotateCcw aria-hidden />
            </button>
          )}
        </div>
        <span title={message.provider ? `${PROVIDER_LABEL[message.provider] ?? message.provider}: ${message.model}` : undefined}>
          {message.provider === 'ollama' ? message.model : message.provider ? (PROVIDER_LABEL[message.provider] ?? message.provider) : ''}
        </span>
        {message.memoriesUsed > 0 && (
          <span title={`${message.memoriesUsed} ${message.memoriesUsed === 1 ? 'memory' : 'memories'} used`}>
            <Brain size={12} aria-hidden /> {message.memoriesUsed}
          </span>
        )}
      </div>
    </div>
  )
}

/** The model menu in the message box: local models, an online service, or the Hermes agent. */
function ModelPicker() {
  const settings = useStore((s) => s.settings)
  const status = useStore((s) => s.status)
  const target = useStore((s) => s.target)
  const { setTarget, updateSettings, setScreen } = useStore.getState()
  const [models, setModels] = useState<InstalledModel[]>([])
  const [online, setOnline] = useState<ProviderInfo[]>([])

  const load = (): void => {
    void window.amber.models
      .status()
      .then((s) => setModels(s.models))
      .catch(() => setModels([]))
    void window.amber.providers.list().then((list) => setOnline(list.filter((p) => p.hasKey && p.enabled)))
  }
  useEffect(load, [status?.ollama, status?.hermes])

  const usingOnline = target === 'amber' && status && status.provider !== 'ollama'
  const label = target === 'hermes' ? 'Hermes' : usingOnline ? `${PROVIDER_LABEL[status.provider] ?? status.provider}` : settings.ai.localModel

  return (
    <Menu
      label="Choose who answers"
      className="model-btn"
      align="right"
      title="Choose who answers"
      button={
        <>
          {label}
          <ChevronDown aria-hidden />
        </>
      }
    >
      {(close) => (
        <>
          <MenuLabel>On this computer</MenuLabel>
          {models.length === 0 && (
            <MenuItem
              onSelect={() => {
                setScreen('models')
                close()
              }}
              icon={<Cpu />}
              hint="Start Ollama or download a model"
            >
              No models yet
            </MenuItem>
          )}
          {models.map((m) => (
            <MenuItem
              key={m.name}
              icon={<Cpu />}
              checked={target === 'amber' && !usingOnline && settings.ai.localModel === m.name}
              hint={m.parameters ? `${m.parameters} parameters` : undefined}
              onSelect={() => {
                setTarget('amber')
                void updateSettings({ ai: { localModel: m.name, mode: settings.ai.mode === 'cloud' ? 'local' : settings.ai.mode } })
                close()
              }}
            >
              {m.name}
            </MenuItem>
          ))}
          {online.length > 0 && (
            <>
              <MenuDivider />
              <MenuLabel>Online</MenuLabel>
              {online.map((p) => (
                <MenuItem
                  key={p.id}
                  icon={<Globe />}
                  hint={p.model}
                  checked={target === 'amber' && settings.ai.mode !== 'local' && settings.ai.cloudProvider === p.id}
                  onSelect={() => {
                    setTarget('amber')
                    void updateSettings({ ai: { cloudProvider: p.id, mode: settings.ai.mode === 'local' ? 'hybrid' : settings.ai.mode } })
                    close()
                  }}
                >
                  {p.name}
                </MenuItem>
              ))}
            </>
          )}
          <MenuDivider />
          <MenuItem
            icon={<Settings2 />}
            onSelect={() => {
              setScreen('models')
              close()
            }}
          >
            Manage models
          </MenuItem>
        </>
      )}
    </Menu>
  )
}

interface Reading {
  name: string
  progress: number
}

export function ChatScreen() {
  const messages = useStore((s) => s.messages)
  const streaming = useStore((s) => s.streaming)
  const activity = useStore((s) => s.activity)
  const conversationId = useStore((s) => s.conversationId)
  const projectId = useStore((s) => s.projectId)
  const target = useStore((s) => s.target)
  const settings = useStore((s) => s.settings)
  const presets = useStore((s) => s.presets)
  const status = useStore((s) => s.status)
  const lastMemory = useStore((s) => s.lastMemory)
  const pending = useStore((s) => s.pendingDocuments)
  const pictures = useStore((s) => s.pendingImages)
  const webSearch = useStore((s) => s.webSearch)
  const study = useStore((s) => s.study)
  const temporary = useStore((s) => s.temporary)
  const focusMessageId = useStore((s) => s.focusMessageId)
  const { send, stop, regenerate, editMessage, showVersion, rewrite, updateSettings, attachDocument, detachDocument, attachImage, detachImage, setWebSearch, setStudy, setTemporary, toggleStar } =
    useStore.getState()
  const voice = useVoice()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reading, setReading] = useState<Reading[]>([])
  const [dragging, setDragging] = useState(false)
  /** The message of yours being edited, and the new text. */
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [projectName, setProjectName] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [findFocus, setFindFocus] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const live = streaming && streaming.conversationId === conversationId ? streaming : null
  const dictating = voice.active && voice.mode === 'dictate'
  const talking = voice.active && voice.mode === 'chat'

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160
    if (nearBottom || !live) el.scrollTop = el.scrollHeight
  }, [messages, live?.content, live?.reasoning, live])

  // Opened from the Starred view: show that reply and mark it briefly.
  useEffect(() => {
    if (!focusMessageId) return
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(focusMessageId)}"]`)
    if (!el) return
    useStore.setState({ focusMessageId: null })
    el.scrollIntoView({ block: 'center' })
    el.classList.add('flash')
    setTimeout(() => el.classList.remove('flash'), 2000)
  }, [focusMessageId, messages])

  useEffect(() => {
    setNotice(null)
    setEditing(null)
    setFinding(false)
    inputRef.current?.focus()
  }, [conversationId])

  // Ctrl + F: find in this chat (only once it has messages).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'f') return
      if (useStore.getState().messages.length === 0) return
      e.preventDefault()
      setFinding(true)
      setFindFocus((n) => n + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!projectId) return setProjectName(null)
    void window.amber.projects.list().then((list) => setProjectName(list.find((p) => p.id === projectId)?.name ?? null))
  }, [projectId])

  const resize = (el: HTMLTextAreaElement | null): void => {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }
  const slash = useSlashMenu(text, setText, inputRef, resize)

  const submit = async (value = text): Promise<void> => {
    const message = value.trim()
    if ((!message && pictures.length === 0) || live) return
    if (dictating) void stopVoiceChat()
    setError(null)
    setText('')
    if (inputRef.current) inputRef.current.style.height = 'auto'
    try {
      await send(message, 'text')
    } catch (e) {
      setText(message)
      setError(errorText(e))
    }
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (slash.onKeyDown(event)) return
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
    if (event.key === 'Escape' && live) void stop()
  }

  /** Resizes pictures on this PC and puts them with the next message. */
  const readPictures = async (files: File[]): Promise<void> => {
    const room = MAX_PENDING_IMAGES - useStore.getState().pendingImages.length
    if (files.length > room) setError(`Up to ${MAX_PENDING_IMAGES} pictures can go with one message.`)
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        attachImage(await readImage(file))
      } catch (e) {
        setError(`${file.name || 'Picture'}: ${errorText(e)}`)
      }
    }
  }

  /** Reads files on this PC (Word, PowerPoint, Excel, PDF, text, code, pictures) and attaches them. */
  const readFiles = async (files: FileList | File[]): Promise<void> => {
    if (target !== 'amber') return setError('Files can only be attached when Amber answers.')
    setError(null)
    const all = Array.from(files)
    const images = all.filter(isImageFile)
    if (images.length) await readPictures(images)
    for (const file of all.filter((f) => !isImageFile(f)).slice(0, 5)) {
      setReading((r) => [...r, { name: file.name, progress: 0 }])
      try {
        const doc = await extractDocument(
          file,
          (p) => setReading((r) => r.map((x) => (x.name === file.name ? { ...x, progress: p } : x))),
          new AbortController().signal,
        )
        attachDocument({ name: file.name, ...doc })
      } catch (e) {
        if (!(e instanceof DocumentCancelledError)) setError(`${file.name}: ${errorText(e)}`)
      } finally {
        setReading((r) => r.filter((x) => x.name !== file.name))
      }
    }
  }

  /** A screenshot or copied picture pasted into the message box is attached. */
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>): void => {
    const images = Array.from(e.clipboardData.files).filter(isImageFile)
    if (images.length === 0) return
    e.preventDefault()
    if (target !== 'amber') return setError('Pictures can only be attached when Amber answers.')
    setError(null)
    void readPictures(images)
  }

  const exportChat = async (): Promise<void> => {
    if (!conversationId) return
    try {
      const path = await window.amber.chat.exportChat(conversationId)
      if (path) setNotice(`Saved to ${path}`)
    } catch (e) {
      setNotice(errorText(e))
    }
  }

  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setDragging(false)
    if (e.dataTransfer.files.length) void readFiles(e.dataTransfer.files)
  }

  const toggleDictation = (): void => {
    if (dictating) return void stopVoiceChat()
    void startDictation((said) => {
      setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${said}` : said))
      requestAnimationFrame(() => resize(inputRef.current))
    })
  }

  const saveToNotes = async (): Promise<void> => {
    if (!conversationId) return
    try {
      setNotice(`Saved to ${await window.amber.chat.saveToObsidian(conversationId)}`)
    } catch (e) {
      setNotice(errorText(e))
    }
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  const empty = messages.length === 0 && !live
  const hasVault = Boolean(settings.obsidian.vaultPath)

  const composer = (
    <div className="composer-wrap">
      {temporary && (
        <p className="temp-banner" role="status">
          <EyeOff aria-hidden /> Temporary chat: not saved, not in your chats, and no memories are used or saved. It’s gone when you leave it or close Amber.
        </p>
      )}
      <div className={`composer${dragging ? ' dragging' : ''}`}>
        {slash.menu}
        {(pending.length > 0 || pictures.length > 0 || reading.length > 0 || (target === 'amber' && (webSearch || study))) && (
          <div className="message-sources composer-attachments" aria-label="Attached to your next message">
            {study && target === 'amber' && (
              <span className="source-chip">
                <GraduationCap aria-hidden /> Study mode
                <button type="button" className="btn ghost icon chip-x" onClick={() => setStudy(false)} aria-label="Turn off study mode">
                  <X aria-hidden />
                </button>
              </span>
            )}
            {webSearch && target === 'amber' && (
              <span className="source-chip">
                <Globe aria-hidden /> Web search
                <button type="button" className="btn ghost icon chip-x" onClick={() => setWebSearch(false)} aria-label="Turn off web search">
                  <X aria-hidden />
                </button>
              </span>
            )}
            {pictures.map((p) => (
              <span key={p.id} className="source-chip image-chip" title={p.name}>
                <img src={p.preview} alt={p.name} />
                <button type="button" className="btn ghost icon chip-x" onClick={() => detachImage(p.id)} aria-label={`Remove ${p.name}`}>
                  <X aria-hidden />
                </button>
              </span>
            ))}
            {pending.map((d) => (
              <span key={d.name} className="source-chip" title={describeDocument(d.kind, d.unitCount)}>
                <FileText aria-hidden /> {d.name}
                <span className="muted">{describeDocument(d.kind, d.unitCount)}</span>
                <button type="button" className="btn ghost icon chip-x" onClick={() => detachDocument(d.name)} aria-label={`Remove ${d.name}`}>
                  <X aria-hidden />
                </button>
              </span>
            ))}
            {reading.map((r) => (
              <span key={r.name} className="source-chip">
                <FileText aria-hidden /> {r.name}
                <span className="muted">Reading… {Math.round(r.progress * 100)}%</span>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          placeholder={
            dictating ? 'Listening… speak, then pause' : target === 'hermes' ? 'Ask Hermes to do something' : study ? 'What are you studying?' : 'How can I help?'
          }
          aria-label="Message"
          onChange={(e) => {
            setText(e.target.value)
            resize(e.target)
          }}
          onKeyDown={onKey}
          onPaste={onPaste}
        />
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={`${ACCEPTED_EXTENSIONS},${IMAGE_EXTENSIONS}`}
          hidden
          aria-label="Choose files"
          onChange={(e) => {
            if (e.target.files?.length) void readFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <div className="composer-bar">
          <Menu label="More options" className="btn ghost icon" title="Attach files, search the web, notes, answer style" button={<Plus aria-hidden />}>
            {(close) => (
              <>
                <MenuItem
                  icon={<Paperclip />}
                  disabled={target !== 'amber'}
                  hint={target === 'amber' ? 'Word, PowerPoint, Excel, PDF, pictures, text or code' : 'Not available with Hermes'}
                  onSelect={() => {
                    close()
                    fileRef.current?.click()
                  }}
                >
                  Attach files
                </MenuItem>
                {target === 'amber' && (
                  <MenuItem
                    icon={<Globe />}
                    checked={webSearch}
                    hint="Look up each question online and cite the pages"
                    onSelect={() => {
                      setWebSearch(!webSearch)
                      close()
                    }}
                  >
                    Search the web
                  </MenuItem>
                )}
                {hasVault && target === 'amber' && (
                  <MenuItem
                    icon={<BookOpen />}
                    checked={settings.obsidian.useInChat}
                    hint="Look up related notes for each message"
                    onSelect={() => {
                      void updateSettings({ obsidian: { useInChat: !settings.obsidian.useInChat } })
                      close()
                    }}
                  >
                    Use my notes
                  </MenuItem>
                )}
                {hasVault && conversationId && !temporary && (
                  <MenuItem
                    icon={<NotebookPen />}
                    onSelect={() => {
                      close()
                      void saveToNotes()
                    }}
                  >
                    Save this chat to Notes
                  </MenuItem>
                )}
                {conversationId && (
                  <MenuItem
                    icon={<Download />}
                    hint="PDF, Word or Markdown"
                    onSelect={() => {
                      close()
                      void exportChat()
                    }}
                  >
                    Export this chat
                  </MenuItem>
                )}
                {target === 'amber' && (
                  <>
                    <MenuDivider />
                    <MenuLabel>Answer style</MenuLabel>
                    {presets.map((p) => (
                      <MenuItem
                        key={p.id}
                        checked={settings.ai.preset === p.id}
                        onSelect={() => {
                          void updateSettings({ ai: { preset: p.id } })
                          close()
                        }}
                      >
                        {p.name}
                      </MenuItem>
                    ))}
                  </>
                )}
              </>
            )}
          </Menu>
          <button
            type="button"
            className={`btn ghost icon mic-btn${dictating ? ' live' : ''}`}
            disabled={talking || voice.starting}
            onClick={toggleDictation}
            aria-label={dictating ? 'Stop dictation' : 'Dictate'}
            title={dictating ? 'Stop dictation' : 'Dictate: speak and your words are typed here'}
          >
            <Mic aria-hidden />
          </button>
          <button
            type="button"
            className={`btn ghost icon mic-btn${talking ? ' live' : ''}`}
            disabled={dictating || voice.starting}
            onClick={() => void (talking ? stopVoiceChat() : startVoiceChat())}
            aria-label={talking ? 'Stop voice chat' : 'Start voice chat'}
            title={talking ? 'Stop voice chat' : 'Voice chat: talk and hear Amber answer'}
          >
            <AudioLines aria-hidden />
          </button>
          {voice.active && (
            <span className="voice-strip">
              <span className="level" aria-hidden>
                <div style={{ width: `${voice.level * 100}%` }} />
              </span>
              {voice.amberSpeaking ? (
                <button type="button" className="btn ghost" onClick={interrupt}>
                  Interrupt
                </button>
              ) : voice.userSpeaking ? (
                'Listening…'
              ) : dictating ? (
                'Speak, then pause'
              ) : (
                'Go ahead, I’m listening'
              )}
            </span>
          )}
          {voice.starting && <span className="voice-strip">Starting…</span>}
          <span className="grow" />
          <ModelPicker />
          {live ? (
            <button type="button" className="btn send-btn" onClick={() => void stop()} aria-label="Stop" title="Stop (Esc)">
              <Square aria-hidden />
            </button>
          ) : (
            <button type="button" className="btn primary send-btn" onClick={() => void submit()} disabled={!text.trim() && pictures.length === 0} aria-label="Send" title="Send (Enter)">
              <ArrowUp aria-hidden />
            </button>
          )}
        </div>
      </div>
      {(error || notice || status?.paused || (voice.error && !voice.active)) && (
        <div className="composer-hint" style={error || voice.error ? { color: 'var(--danger)' } : undefined} role={error ? 'alert' : undefined}>
          {error ?? notice ?? (voice.error && !voice.active ? voice.error : 'Amber is paused.')}
        </div>
      )}
    </div>
  )

  return (
    <div
      className="chat"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={onDrop}
    >
      <div className="chat-main">
        {empty ? (
          <div className="chat-welcome">
            <div className="greeting">
              <Emblem size={44} />
              <h1>{target === 'hermes' ? 'What should Hermes do?' : greeting()}</h1>
            </div>
            {projectName && <p className="muted">New chat in {projectName}</p>}
            {composer}
            {!conversationId && (
              <label className="temp-switch">
                <Switch checked={temporary} onChange={setTemporary} label="Temporary chat" />
                Temporary chat
              </label>
            )}
            {target === 'amber' && (
              <div className="suggestions">
                {(study ? STUDY_SUGGESTIONS : SUGGESTIONS).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="suggestion"
                    onClick={() => {
                      setText(s.endsWith('…') ? s.slice(0, -1) : s)
                      inputRef.current?.focus()
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {finding && (
              <FindBar
                root={scrollRef}
                watch={`${messages.length}|${messages.at(-1)?.id}|${live?.content.length ?? 0}`}
                focusKey={findFocus}
                onClose={() => {
                  setFinding(false)
                  inputRef.current?.focus()
                }}
              />
            )}
            <div className="chat-scroll" ref={scrollRef}>
              <div className="chat-thread">
                {projectName && <p className="muted small thread-project">In project {projectName}</p>}
                {messages.map((m) =>
                  editing?.id === m.id ? (
                    <div key={m.id} className="message user editing">
                      <textarea
                        className="textarea"
                        autoFocus
                        value={editing.text}
                        aria-label="Edit your message"
                        onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditing(null)
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            if (!editing.text.trim()) return
                            setEditing(null)
                            void editMessage(m.id, editing.text).catch((er) => setError(errorText(er)))
                          }
                        }}
                      />
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          disabled={!editing.text.trim()}
                          onClick={() => {
                            setEditing(null)
                            void editMessage(m.id, editing.text).catch((er) => setError(errorText(er)))
                          }}
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  ) : (
                    <MessageView
                      key={m.id}
                      message={m}
                      isLast={m.id === lastAssistant?.id && !live}
                      busy={Boolean(live)}
                      onEdit={() => setEditing({ id: m.id, text: m.content })}
                      onRegenerate={() => void regenerate().catch((e) => setError(errorText(e)))}
                      onStar={temporary ? undefined : () => void toggleStar(m.id).catch((e) => setError(errorText(e)))}
                      onShowVersion={(id) => void showVersion(id).catch((e) => setError(errorText(e)))}
                      onRewrite={(style) => void rewrite(m.id, style).catch((e) => setError(errorText(e)))}
                    />
                  ),
                )}
                {live && (
                  <div className="message assistant">
                    <Reasoning text={live.reasoning} live={!live.content} />
                    <div className="message-body">
                      {live.content ? <Markdown text={live.content} /> : <span className="muted">{activity ?? (live.reasoning ? '' : 'Thinking…')}</span>}
                      <span className="cursor" aria-hidden />
                    </div>
                  </div>
                )}
                {lastMemory && (
                  <div className="notice ok small">
                    <Brain size={12} aria-hidden /> Remembered: “{lastMemory.text}”
                  </div>
                )}
              </div>
            </div>
            {composer}
          </>
        )}
      </div>
      {dragging && (
        <div className="drop-hint" aria-hidden>
          Drop files or pictures to attach them
        </div>
      )}
    </div>
  )
}
