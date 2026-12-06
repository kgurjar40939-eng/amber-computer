import { Pin, Search, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ChatDateFilter, Conversation, Project, StarredReply, Tag } from '@shared/types'
import { BulkBar } from '../components/BulkBar'
import { ChatRowActions } from '../components/ChatRowActions'
import { TagManager } from '../components/Tags'
import { Card, errorText, formatWhen, Notice, PageHead } from '../components/ui'
import { useStore } from '../store'

type View = 'all' | 'starred' | 'archived'

/** The filter row's choices; an empty string means "any". */
interface Filters {
  tagId: string
  date: '' | ChatDateFilter
  model: string
  projectId: string
  has: '' | 'documents' | 'pictures'
}

const NO_FILTERS: Filters = { tagId: '', date: '', model: '', projectId: '', has: '' }

/** Replies you starred, newest star first. Clicking one opens its chat at that reply. */
function StarredList() {
  const openConversation = useStore((s) => s.openConversation)
  const [items, setItems] = useState<StarredReply[] | null>(null)
  const load = (): void => void window.amber.chat.starred().then(setItems)
  useEffect(load, [])

  const unstar = async (r: StarredReply): Promise<void> => {
    await window.amber.chat.star(r.messageId, false)
    load()
  }

  if (!items) return null
  if (items.length === 0) return <div className="empty">No starred replies yet. Press the star under a reply to keep it here.</div>
  return (
    <div className="list">
      {items.map((r) => (
        <div key={r.messageId} className="list-item clickable" onClick={() => void openConversation(r.conversationId, r.messageId)}>
          <div className="grow">
            <div className="title">{r.conversationTitle}</div>
            <div className="muted small starred-snippet">{r.snippet || 'An empty reply'}</div>
            <div className="muted small">Starred {formatWhen(r.starredAt)}</div>
          </div>
          <button
            type="button"
            className="btn ghost icon star-btn on"
            aria-label={`Unstar reply in ${r.conversationTitle}`}
            title="Unstar"
            onClick={(e) => {
              e.stopPropagation()
              void unstar(r)
            }}
          >
            <Star aria-hidden />
          </button>
        </div>
      ))}
    </div>
  )
}

export function HistoryScreen() {
  const version = useStore((s) => s.historyVersion)
  const openConversation = useStore((s) => s.openConversation)
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<Conversation[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [view, setView] = useState<View>('all')
  const [tags, setTags] = useState<Tag[]>([])
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [models, setModels] = useState<string[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [managingTags, setManagingTags] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const filtering = Object.values(filters).some(Boolean)
  const setFilter = (patch: Partial<Filters>): void => setFilters((f) => ({ ...f, ...patch }))

  const load = async (q = query): Promise<void> => {
    try {
      const [list, allTags] = await Promise.all([
        window.amber.chat.list(q, {
          archived: view === 'archived',
          tagId: filters.tagId || null,
          date: filters.date || null,
          model: filters.model || null,
          projectId: filters.projectId || null,
          has: filters.has || null,
        }),
        window.amber.tags.list(),
      ])
      setItems(list)
      setTags(allTags)
      // A filter on a tag that was just deleted shows everything again.
      if (filters.tagId && !allTags.some((t) => t.id === filters.tagId)) setFilter({ tagId: '' })
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void load(query), 200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, version, filters, view])

  useEffect(() => {
    void window.amber.chat.models().then(setModels)
    void window.amber.projects.list().then(setProjects)
  }, [version])

  // A different list means a fresh selection.
  useEffect(() => setSelected(new Set()), [view, filters, query])

  const toggleSelected = (id: string): void =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const visibleSelected = items.filter((c) => selected.has(c.id)).map((c) => c.id)
  const allSelected = items.length > 0 && visibleSelected.length === items.length

  const bulkDone = (message: string, gone: boolean, failed?: boolean): void => {
    if (failed) {
      setError(message)
      return
    }
    setError(null)
    setSaved(message)
    if (gone) {
      // If the open chat was among those deleted, start a new one.
      const current = useStore.getState().conversationId
      if (current && visibleSelected.includes(current)) {
        void window.amber.chat.get(current).then((still) => !still && useStore.getState().newConversation())
      }
      setSelected(new Set())
    }
    useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 }))
  }

  const tagsChanged = (message?: string): void => {
    setError(message ?? null)
    void load()
  }

  // Electron has no window.prompt, so renaming happens inline.
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null)
  const saveRename = async (): Promise<void> => {
    if (!editing?.title.trim()) return setEditing(null)
    try {
      await window.amber.chat.rename(editing.id, editing.title)
    } catch (e) {
      setError(errorText(e))
    }
    setEditing(null)
    await load()
  }

  const remove = async (c: Conversation): Promise<void> => {
    if (!window.confirm(`Delete “${c.title}”? This cannot be undone.`)) return
    await window.amber.chat.remove(c.id)
    if (useStore.getState().conversationId === c.id) useStore.getState().newConversation()
    useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 }))
    await load()
  }

  const archive = async (c: Conversation, archived: boolean): Promise<void> => {
    try {
      await window.amber.chat.archive([c.id], archived)
      setSaved(archived ? `Archived “${c.title}”. Find it under Archived.` : `Restored “${c.title}”.`)
      useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 }))
    } catch (e) {
      setError(errorText(e))
    }
  }

  const togglePin = async (c: Conversation): Promise<void> => {
    try {
      await window.amber.chat.pin(c.id, c.pinnedAt === null)
      setError(null)
      useStore.setState((s) => ({ historyVersion: s.historyVersion + 1 }))
    } catch (e) {
      setError(errorText(e))
    }
  }

  const exportChat = async (c: Conversation): Promise<void> => {
    try {
      const path = await window.amber.chat.exportChat(c.id)
      if (path) setSaved(`Saved to ${path}`)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const removeAll = async (): Promise<void> => {
    if (!window.confirm('Delete every conversation? This cannot be undone.')) return
    await window.amber.chat.removeAll()
    useStore.getState().newConversation()
    useStore.setState((st) => ({ historyVersion: st.historyVersion + 1 }))
    await load()
  }

  return (
    <div className="page">
      <PageHead
        title="Chats"
        hint="Your conversations are saved on this computer only."
        actions={
          <button type="button" className="btn danger" onClick={() => void removeAll()} disabled={!items.length}>
            Delete all
          </button>
        }
      />
      <div className="segmented" role="group" aria-label="Show">
        {(
          [
            ['all', 'All chats'],
            ['starred', 'Starred'],
            ['archived', 'Archived'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
            {label}
          </button>
        ))}
      </div>
      {view !== 'starred' && (
        <>
          <div className="row">
            <Search size={16} aria-hidden />
            <input
              className="input grow"
              placeholder={view === 'archived' ? 'Search archived chats' : 'Search your chats'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search conversations"
            />
          </div>
          <div className="row chat-filters" role="group" aria-label="Filters">
            <select className="select" value={filters.date} onChange={(e) => setFilter({ date: e.target.value as Filters['date'] })} aria-label="Filter by date">
              <option value="">Any time</option>
              <option value="today">Today</option>
              <option value="week">Last 7 days</option>
              <option value="month">Last 30 days</option>
              <option value="older">Older than 30 days</option>
            </select>
            <select className="select" value={filters.tagId} onChange={(e) => setFilter({ tagId: e.target.value })} aria-label="Filter by tag">
              <option value="">Any tag</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select className="select" value={filters.model} onChange={(e) => setFilter({ model: e.target.value })} aria-label="Filter by model">
              <option value="">Any model</option>
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select className="select" value={filters.projectId} onChange={(e) => setFilter({ projectId: e.target.value })} aria-label="Filter by project">
              <option value="">Any project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select className="select" value={filters.has} onChange={(e) => setFilter({ has: e.target.value as Filters['has'] })} aria-label="Filter by attachments">
              <option value="">With or without files</option>
              <option value="documents">With documents</option>
              <option value="pictures">With pictures</option>
            </select>
            {filtering && (
              <button type="button" className="btn ghost" onClick={() => setFilters(NO_FILTERS)}>
                Clear filters
              </button>
            )}
            <span className="grow" />
            <button type="button" className="btn ghost" aria-expanded={managingTags} onClick={() => setManagingTags((m) => !m)}>
              Manage tags
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={selecting}
              disabled={!selecting && items.length === 0}
              onClick={() => {
                setSelecting((on) => !on)
                setSelected(new Set())
              }}
            >
              {selecting ? 'Done' : 'Select'}
            </button>
          </div>
          {managingTags && (
            <Card title="Tags" hint="Rename or delete tags. Deleting a tag never deletes chats.">
              <TagManager tags={tags} onChanged={tagsChanged} />
            </Card>
          )}
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {saved && <Notice kind="ok">{saved}</Notice>}
      {selecting && view !== 'starred' && (
        <BulkBar
          ids={visibleSelected}
          archivedView={view === 'archived'}
          projects={projects}
          tags={tags}
          allSelected={allSelected}
          onSelectAll={() => setSelected(allSelected ? new Set() : new Set(items.map((c) => c.id)))}
          onDone={bulkDone}
        />
      )}
      <Card>
        {view === 'starred' ? (
          <StarredList />
        ) : items.length === 0 ? (
          <div className="empty">
            {query || filtering
              ? 'No chats match.'
              : view === 'archived'
                ? 'No archived chats. Archive a chat to hide it from Recents without deleting it.'
                : 'No conversations yet.'}
          </div>
        ) : (
          <div className="list">
            {items.map((c) => (
              <div
                key={c.id}
                className={`list-item clickable${selected.has(c.id) ? ' active' : ''}`}
                onClick={() => (selecting ? toggleSelected(c.id) : editing?.id !== c.id && void openConversation(c.id))}
              >
                {selecting && (
                  <input
                    type="checkbox"
                    className="check"
                    checked={selected.has(c.id)}
                    aria-label={`Select ${c.title}`}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleSelected(c.id)}
                  />
                )}
                <div className="grow">
                  {editing?.id === c.id ? (
                    <input
                      className="input"
                      autoFocus
                      value={editing.title}
                      aria-label="New title"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void saveRename()
                        if (e.key === 'Escape') setEditing(null)
                      }}
                      onBlur={() => void saveRename()}
                    />
                  ) : (
                    <div className="title">
                      {c.pinnedAt !== null && <Pin className="pin-mark" aria-label="Pinned" />}
                      {c.title}
                    </div>
                  )}
                  <div className="muted small">
                    {c.messageCount} {c.messageCount === 1 ? 'message' : 'messages'}, last {formatWhen(c.updatedAt)}
                  </div>
                  {c.tags.length > 0 && (
                    <div className="tag-row" aria-label="Tags">
                      {c.tags.map((t) => (
                        <span key={t.id} className="tag">
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {!selecting && (
                  <ChatRowActions
                    conversation={c}
                    tags={tags}
                    onTagsChanged={tagsChanged}
                    onArchive={() => void archive(c, c.archivedAt === null)}
                    onPin={() => void togglePin(c)}
                    onExport={() => void exportChat(c)}
                    onRename={() => setEditing({ id: c.id, title: c.title })}
                    onDelete={() => void remove(c)}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
