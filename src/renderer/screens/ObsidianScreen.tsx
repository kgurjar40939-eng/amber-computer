import { BookOpen, FolderOpen, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { KnownVault, NoteHit, VaultStatus } from '@shared/types'
import { Card, errorText, formatWhen, Notice, PageHead, Setting, Switch } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

export function ObsidianScreen() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [known, setKnown] = useState<KnownVault[]>([])
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<NoteHit[]>([])
  const [capture, setCapture] = useState('')
  const [noteTitle, setNoteTitle] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [exclusions, setExclusions] = useState(settings.obsidian.exclusions.join('\n'))

  useEffect(() => {
    void window.amber.obsidian.status().then(setStatus)
    void window.amber.obsidian.knownVaults().then(setKnown)
    return onAmberEvent((event) => {
      if (event.type === 'obsidian:index') setStatus(event.status)
    })
  }, [])

  useEffect(() => {
    if (!query.trim()) {
      setHits([])
      return
    }
    const t = setTimeout(() => void window.amber.obsidian.search(query).then(setHits), 200)
    return () => clearTimeout(t)
  }, [query, status?.lastIndexedAt])

  const run = async (fn: () => Promise<string | void>): Promise<void> => {
    setMessage(null)
    try {
      const text = await fn()
      if (text) setMessage({ ok: true, text })
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    }
  }

  if (!status) return <div className="page"><p className="muted">Loading…</p></div>

  return (
    <div className="page">
      <PageHead title="Notes" hint="Connect your Obsidian vault and Amber answers from your notes, showing which ones it used. Your notes are never changed." />
      {message && <Notice kind={message.ok ? 'ok' : 'error'}>{message.text}</Notice>}

      {!status.connected ? (
        <Card title="Connect your vault" hint="Choose the folder that holds your notes. Obsidian doesn't need to be open, or even installed.">
          {known.length > 0 && (
            <div className="list">
              {known.map((v) => (
                <div key={v.path} className="list-item">
                  <div className="grow">
                    <div className="title">{v.name}</div>
                    <div className="muted small">{v.path}</div>
                  </div>
                  <button type="button" className="btn" onClick={() => void run(async () => setStatus(await window.amber.obsidian.setVault(v.path)))}>
                    Connect
                  </button>
                </div>
              ))}
            </div>
          )}
          <div>
            <button type="button" className="btn primary" onClick={() => void run(async () => setStatus(await window.amber.obsidian.chooseVault()))}>
              <FolderOpen aria-hidden /> Choose vault folder
            </button>
          </div>
        </Card>
      ) : (
        <Card
          title={status.name ?? 'Vault'}
          hint={status.path}
          actions={
            <>
              <button type="button" className="btn" disabled={status.indexing} onClick={() => void run(async () => setStatus(await window.amber.obsidian.reindex()))}>
                <RefreshCw aria-hidden /> {status.indexing ? 'Indexing…' : 'Re-index'}
              </button>
              <button
                type="button"
                className="btn ghost danger"
                onClick={() => {
                  if (window.confirm('Disconnect this vault? Its search index is deleted; your notes are not touched.')) void run(async () => setStatus(await window.amber.obsidian.setVault(null)))
                }}
              >
                Disconnect
              </button>
            </>
          }
        >
          <p className="muted small">
            {status.indexing ? 'Reading your notes…' : `${status.notes} ${status.notes === 1 ? 'note' : 'notes'} ready`}
            {status.lastIndexedAt && !status.indexing ? `, updated ${formatWhen(status.lastIndexedAt)}` : ''}. New and edited notes are picked up automatically.
          </p>
          {status.error && <Notice kind="error">{status.error}</Notice>}
          <Setting title="Use my notes in chat" hint="Amber looks up relevant notes for each message and lists the ones it used.">
            <Switch checked={settings.obsidian.useInChat} label="Use my notes in chat" onChange={(v) => void updateSettings({ obsidian: { useInChat: v } })} />
          </Setting>
          <Setting title="Read-only" hint="Amber will not create notes or append to daily notes.">
            <Switch checked={settings.obsidian.readOnly} label="Read-only" onChange={(v) => void updateSettings({ obsidian: { readOnly: v } })} />
          </Setting>
          <label className="field">
            <span>Excluded folders (one per line, relative to the vault). .obsidian and .trash are always excluded.</span>
            <textarea
              className="textarea"
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
              onBlur={() =>
                void updateSettings({
                  obsidian: {
                    exclusions: exclusions
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
            />
          </label>
        </Card>
      )}

      {status.connected && (
        <>
          <Card title="Search notes">
            <div className="row">
              <Search size={16} aria-hidden />
              <input className="input grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your vault" aria-label="Search notes" />
            </div>
            {query && hits.length === 0 && <p className="muted small">No matches.</p>}
            <div className="list">
              {hits.map((h, i) => (
                <div key={`${h.path}-${i}`} className="list-item clickable" onClick={() => void run(() => window.amber.obsidian.open(h.path))}>
                  <BookOpen size={16} aria-hidden />
                  <div className="grow">
                    <div className="title">
                      {h.title}
                      {h.heading ? ` › ${h.heading}` : ''}
                    </div>
                    <div className="hit-snippet">{h.snippet}</div>
                    <div className="muted small">{h.path}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Write to the vault" hint={settings.obsidian.readOnly ? 'The vault is read-only in Amber.' : 'New notes go into a Amber folder. Existing notes are never overwritten or deleted.'}>
            <label className="field">
              <span>Quick capture: appended to today's daily note</span>
              <textarea className="textarea" value={capture} onChange={(e) => setCapture(e.target.value)} />
            </label>
            <div className="row">
              <input className="input grow" value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder="Title for a new note" aria-label="New note title" />
              <button
                type="button"
                className="btn"
                disabled={settings.obsidian.readOnly || !capture.trim()}
                onClick={() =>
                  void run(async () => {
                    await window.amber.obsidian.appendDaily(capture)
                    setCapture('')
                    return 'Added to today’s daily note.'
                  })
                }
              >
                Append to daily note
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={settings.obsidian.readOnly || !capture.trim() || !noteTitle.trim()}
                onClick={() =>
                  void run(async () => {
                    const path = await window.amber.obsidian.createNote(noteTitle, capture)
                    setCapture('')
                    setNoteTitle('')
                    return `Created ${path}.`
                  })
                }
              >
                Create note
              </button>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
