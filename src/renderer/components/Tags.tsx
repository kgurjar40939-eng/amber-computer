import { Check, Pencil, Tag as TagIcon, Trash, X } from 'lucide-react'
import { useState } from 'react'
import type { Conversation, Tag } from '@shared/types'
import { Menu, MenuDivider, MenuItem, MenuLabel } from './Menu'
import { errorText } from './ui'

/** The tag button on a chat in the list: tick existing tags or type a new one. */
export function TagMenu({ conversation, tags, onChanged }: { conversation: Conversation; tags: Tag[]; onChanged(error?: string): void }) {
  const [name, setName] = useState('')
  const has = new Set(conversation.tags.map((t) => t.id))

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    try {
      await action()
      onChanged()
    } catch (e) {
      onChanged(errorText(e))
    }
  }

  const addNew = async (close: () => void): Promise<void> => {
    if (!name.trim()) return
    await run(() => window.amber.tags.apply([conversation.id], name))
    setName('')
    close()
  }

  return (
    <Menu label={`Tags for ${conversation.title}`} className="btn ghost icon" align="right" placement="down" title="Tags" button={<TagIcon aria-hidden />}>
      {(close) => (
        <>
          {tags.length > 0 && <MenuLabel>Tags</MenuLabel>}
          {tags.map((t) => (
            <MenuItem
              key={t.id}
              checked={has.has(t.id)}
              onSelect={() =>
                void run(() => (has.has(t.id) ? window.amber.tags.unapply([conversation.id], t.id) : window.amber.tags.apply([conversation.id], t.name)))
              }
            >
              {t.name}
            </MenuItem>
          ))}
          {tags.length > 0 && <MenuDivider />}
          <form
            className="tag-new"
            onSubmit={(e) => {
              e.preventDefault()
              void addNew(close)
            }}
          >
            <input className="input" value={name} maxLength={30} placeholder="New tag" aria-label="New tag" onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn" disabled={!name.trim()}>
              Add
            </button>
          </form>
        </>
      )}
    </Menu>
  )
}

/** Rename or delete tags. Deleting a tag never deletes the chats it was on. */
export function TagManager({ tags, onChanged }: { tags: Tag[]; onChanged(error?: string): void }) {
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    try {
      await action()
      onChanged()
    } catch (e) {
      onChanged(errorText(e))
    }
  }

  const remove = (t: Tag): void => {
    const count = t.chatCount ?? 0
    const on = count === 1 ? 'It is on 1 chat' : `It is on ${count} chats`
    if (!window.confirm(`Delete the tag “${t.name}”? ${on}; the chats themselves stay.`)) return
    void run(() => window.amber.tags.remove(t.id))
  }

  if (tags.length === 0) return <div className="empty">No tags yet. Add one with the tag button next to a chat.</div>
  return (
    <div className="list" aria-label="Your tags">
      {tags.map((t) =>
        editing?.id === t.id ? (
          <form
            key={t.id}
            className="list-item"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => window.amber.tags.rename(t.id, editing.name)).then(() => setEditing(null))
            }}
          >
            <input
              className="input grow"
              autoFocus
              value={editing.name}
              maxLength={30}
              aria-label={`New name for ${t.name}`}
              onChange={(e) => setEditing({ id: t.id, name: e.target.value })}
              onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
            />
            <button type="submit" className="btn ghost icon" aria-label="Save name" disabled={!editing.name.trim()}>
              <Check aria-hidden />
            </button>
            <button type="button" className="btn ghost icon" aria-label="Cancel" onClick={() => setEditing(null)}>
              <X aria-hidden />
            </button>
          </form>
        ) : (
          <div key={t.id} className="list-item">
            <span className="tag">{t.name}</span>
            <span className="muted small grow">{t.chatCount === 1 ? '1 chat' : `${t.chatCount ?? 0} chats`}</span>
            <button type="button" className="btn ghost icon" aria-label={`Rename tag ${t.name}`} onClick={() => setEditing({ id: t.id, name: t.name })}>
              <Pencil aria-hidden />
            </button>
            <button type="button" className="btn ghost icon danger" aria-label={`Delete tag ${t.name}`} onClick={() => remove(t)}>
              <Trash aria-hidden />
            </button>
          </div>
        ),
      )}
    </div>
  )
}
