import { Pin, PinOff, Trash } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Memory, MemoryCategory } from '@shared/types'
import { Card, errorText, formatWhen, Notice, PageHead, Setting, Switch } from '../components/ui'
import { useStore } from '../store'

const CATEGORIES: { id: MemoryCategory; label: string }[] = [
  { id: 'profile', label: 'About me (always used)' },
  { id: 'preference', label: 'Preference' },
  { id: 'project', label: 'Project' },
  { id: 'fact', label: 'Fact' },
]

export function MemoryScreen() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const [items, setItems] = useState<Memory[]>([])
  const [text, setText] = useState('')
  const [category, setCategory] = useState<MemoryCategory>('fact')
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => setItems(await window.amber.memory.list())
  useEffect(() => {
    void load()
  }, [])

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
      await load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <div className="page">
      <PageHead
        title="Memory"
        hint="Things Amber keeps in mind across chats. It only saves something when you say “remember that…” or add it here."
        actions={
          <button
            type="button"
            className="btn danger"
            disabled={!items.length}
            onClick={() => {
              if (window.confirm('Delete every memory? This cannot be undone.')) void run(() => window.amber.memory.removeAll())
            }}
          >
            Delete all
          </button>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      <Card>
        <Setting title="Use memory" hint="Pinned memories are always used. Others are used when they relate to what you ask.">
          <Switch checked={settings.memory.enabled} label="Use memory" onChange={(v) => void updateSettings({ memory: { enabled: v } })} />
        </Setting>
        <div className="row">
          <input
            className="input grow"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. I prefer answers in short bullet points"
            aria-label="New memory"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && text.trim()) void run(async () => {
                await window.amber.memory.add(text, category)
                setText('')
              })
            }}
          />
          <select className="select" style={{ width: 'auto' }} value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)} aria-label="Category">
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn primary"
            disabled={!text.trim()}
            onClick={() =>
              void run(async () => {
                await window.amber.memory.add(text, category)
                setText('')
              })
            }
          >
            Add
          </button>
        </div>
      </Card>
      <Card>
        {items.length === 0 ? (
          <div className="empty">Nothing remembered yet. Try saying “remember that my name is …” in chat.</div>
        ) : (
          <div className="list">
            {items.map((m) => (
              <div key={m.id} className="list-item">
                <div className="grow">
                  <div className="selectable">{m.text}</div>
                  <div className="muted small">
                    {CATEGORIES.find((c) => c.id === m.category)?.label ?? m.category}, {formatWhen(m.updatedAt)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn ghost icon"
                  aria-label={m.pinned ? 'Unpin' : 'Pin (always use)'}
                  title={m.pinned ? 'Unpin' : 'Pin: always include this memory'}
                  onClick={() => void run(() => window.amber.memory.update(m.id, { pinned: !m.pinned }))}
                >
                  {m.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                </button>
                <button type="button" className="btn ghost icon danger" aria-label="Delete memory" onClick={() => void run(() => window.amber.memory.remove(m.id))}>
                  <Trash aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
