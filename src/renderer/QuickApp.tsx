import { ArrowUp, Maximize2, Plus, Square, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Markdown } from './components/Markdown'
import { useSlashMenu } from './components/SlashMenu'
import { Emblem, errorText } from './components/ui'
import { useStore } from './store'

/** The quick chat window: ask something from any app, then carry on in Amber if you like. */
export function QuickApp() {
  const ready = useStore((s) => s.ready)
  const init = useStore((s) => s.init)
  const messages = useStore((s) => s.messages)
  const streaming = useStore((s) => s.streaming)
  const activity = useStore((s) => s.activity)
  const conversationId = useStore((s) => s.conversationId)
  const model = useStore((s) => s.settings.ai.localModel)
  const { send, stop, newConversation } = useStore.getState()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void init()
    const focus = (): void => inputRef.current?.focus()
    window.addEventListener('focus', focus)
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') window.amber.quick.hide()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('focus', focus)
      window.removeEventListener('keydown', onKey)
    }
  }, [init])

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages, streaming?.content])

  const live = streaming && streaming.conversationId === conversationId ? streaming : null

  const submit = async (): Promise<void> => {
    const value = text.trim()
    if (!value || live) return
    setText('')
    setError(null)
    try {
      await send(value, 'text')
    } catch (e) {
      setText(value)
      setError(errorText(e))
    }
  }

  const slash = useSlashMenu(text, setText, inputRef)

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (slash.onKeyDown(e)) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit()
    }
  }

  if (!ready) return null
  const recent = messages.slice(-6)

  return (
    <div className="quick">
      <header className="quick-head">
        <Emblem size={18} />
        <span className="quick-title">Amber</span>
        <span className="muted small">{model}</span>
        <span className="grow" />
        <button type="button" className="btn ghost icon" title="New chat" aria-label="New chat" onClick={() => newConversation(null)}>
          <Plus aria-hidden />
        </button>
        {conversationId && (
          <button type="button" className="btn ghost icon" title="Open in Amber" aria-label="Open in Amber" onClick={() => window.amber.quick.openInMain(conversationId)}>
            <Maximize2 aria-hidden />
          </button>
        )}
        <button type="button" className="btn ghost icon" title="Close (Esc)" aria-label="Close" onClick={() => window.amber.quick.hide()}>
          <X aria-hidden />
        </button>
      </header>
      <div className="quick-body" ref={scrollRef}>
        {recent.length === 0 && !live && <p className="muted quick-empty">Ask anything. Press Esc to close.</p>}
        {recent.map((m) => (
          <div key={m.id} className={`message ${m.role}`}>
            <div className="message-body">{m.role === 'assistant' ? <Markdown text={m.content} /> : m.content}</div>
            {m.error && <div className={m.content ? 'message-note' : 'message-error'}>{m.error}</div>}
          </div>
        ))}
        {live && (
          <div className="message assistant">
            <div className="message-body">
              {live.content ? <Markdown text={live.content} /> : <span className="muted">{activity ?? 'Thinking…'}</span>}
              <span className="cursor" aria-hidden />
            </div>
          </div>
        )}
      </div>
      <div className="quick-composer">
        {slash.menu}
        <textarea ref={inputRef} autoFocus rows={1} value={text} placeholder="Ask Amber" aria-label="Message" onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        {live ? (
          <button type="button" className="btn send-btn" onClick={() => void stop()} aria-label="Stop">
            <Square aria-hidden />
          </button>
        ) : (
          <button type="button" className="btn primary send-btn" disabled={!text.trim()} onClick={() => void submit()} aria-label="Send">
            <ArrowUp aria-hidden />
          </button>
        )}
      </div>
      {error && <p className="small quick-error">{error}</p>}
    </div>
  )
}
