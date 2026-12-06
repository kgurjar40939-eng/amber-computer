import { useEffect, useState } from 'react'
import type { ChatMessage, Conversation, SourceRef } from '@shared/types'
import { Markdown } from './components/Markdown'
import { imageUrl } from './lib/images'

// A chat laid out on white pages for "Export this chat" as PDF. It runs in a hidden window and
// tells Amber when everything (formulas, pictures, fonts) is in place, so the PDF is complete.

interface Loaded {
  conversation: Conversation | null
  messages: ChatMessage[]
  pictures: Record<string, string>
}

const sourceText = (s: SourceRef): string => (s.kind === 'web' ? `${s.title} (${s.url ?? s.path})` : s.heading ? `${s.title}, ${s.heading}` : s.title)

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

export function PrintApp({ conversationId }: { conversationId: string }) {
  const [data, setData] = useState<Loaded | null>(null)

  useEffect(() => {
    void (async () => {
      const found = await window.amber.chat.get(conversationId).catch(() => null)
      const messages = (found?.messages ?? []).filter((m) => m.content.trim() || m.error)
      const pictures: Record<string, string> = {}
      for (const id of messages.flatMap((m) => m.images)) pictures[id] = await imageUrl(id).catch(() => '')
      setData({ conversation: found?.conversation ?? null, messages, pictures })
    })()
  }, [conversationId])

  useEffect(() => {
    if (!data) return
    void (async () => {
      await document.fonts.ready
      await Promise.all(Array.from(document.images).map((img) => img.decode().catch(() => undefined)))
      await nextFrame()
      await nextFrame()
      await window.amber.app.printReady()
    })()
  }, [data])

  if (!data) return null
  if (!data.conversation) return <p className="print-doc">This chat no longer exists.</p>
  const exportedOn = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <article className="print-doc">
      <header>
        <h1>{data.conversation.title}</h1>
        <p className="print-muted">Exported from Amber on {exportedOn}</p>
      </header>
      {data.messages.map((m) => (
        <section key={m.id} className={`print-message ${m.role}`}>
          <div className="print-label">{m.role === 'user' ? 'You' : 'Amber'}</div>
          {m.role === 'user' ? (
            <>
              {m.attachments.length > 0 && <p className="print-muted">Attached: {m.attachments.join(', ')}</p>}
              {m.images.length > 0 && (
                <div className="print-images">
                  {m.images.map((id) => (data.pictures[id] ? <img key={id} src={data.pictures[id]} alt="" /> : null))}
                </div>
              )}
              <div className="print-text">{m.content}</div>
            </>
          ) : (
            <>
              {m.content.trim() ? (
                <div className="message-body">
                  <Markdown text={m.content} />
                </div>
              ) : (
                <p className="print-muted">No reply: {m.error}</p>
              )}
              {m.sources.length > 0 && (
                <ol className="print-sources">
                  {m.sources.map((s, i) => (
                    <li key={i}>{sourceText(s)}</li>
                  ))}
                </ol>
              )}
            </>
          )}
        </section>
      ))}
    </article>
  )
}
