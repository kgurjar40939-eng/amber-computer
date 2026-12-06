import { Archive, ArchiveRestore, Download, FolderInput, Tag as TagIcon, Trash } from 'lucide-react'
import { useState } from 'react'
import type { Project, Tag } from '@shared/types'
import { Menu, MenuDivider, MenuItem, MenuLabel } from './Menu'
import { errorText } from './ui'

const chats = (n: number): string => (n === 1 ? '1 chat' : `${n} chats`)

/**
 * The bar shown while choosing several chats on the Chats page: move them to a project, tag,
 * archive (or restore), export or delete them all at once.
 */
export function BulkBar({
  ids,
  archivedView,
  projects,
  tags,
  allSelected,
  onSelectAll,
  onDone,
}: {
  ids: string[]
  archivedView: boolean
  projects: Project[]
  tags: Tag[]
  allSelected: boolean
  onSelectAll(): void
  /** After an action: a message for the page, and whether the chats left the list (so the selection is cleared). */
  onDone(message: string, gone: boolean, failed?: boolean): void
}) {
  const [tagName, setTagName] = useState('')
  const n = ids.length

  const run = async (action: () => Promise<string | null>, gone = false): Promise<void> => {
    try {
      const message = await action()
      if (message) onDone(message, gone)
    } catch (e) {
      onDone(errorText(e), false, true)
    }
  }

  const tag = (name: string, close: () => void): void => {
    close()
    void run(async () => {
      const t = await window.amber.tags.apply(ids, name)
      setTagName('')
      return `Tagged ${chats(n)} “${t.name}”.`
    })
  }

  const remove = (): void => {
    if (!window.confirm(`Delete ${chats(n)}? This cannot be undone.`)) return
    void run(async () => {
      await window.amber.chat.removeMany(ids)
      return `Deleted ${chats(n)}.`
    }, true)
  }

  return (
    <div className="bulk-bar" role="toolbar" aria-label="Selected chats">
      <span className="bulk-count" aria-live="polite">
        {n === 0 ? 'Choose chats' : `${chats(n)} selected`}
      </span>
      <button type="button" className="btn ghost" onClick={onSelectAll}>
        {allSelected ? 'Select none' : 'Select all'}
      </button>
      <span className="grow" />
      <Menu label="Move to project" className="btn ghost" placement="down" align="right" button={<><FolderInput aria-hidden /> Move</>}>
        {(close) => (
          <>
            <MenuLabel>Move {chats(n)} to</MenuLabel>
            {projects.map((p) => (
              <MenuItem
                key={p.id}
                disabled={n === 0}
                onSelect={() => {
                  close()
                  void run(async () => {
                    await window.amber.chat.moveToProject(ids, p.id)
                    return `Moved ${chats(n)} to ${p.name}.`
                  })
                }}
              >
                {p.name}
              </MenuItem>
            ))}
            {projects.length > 0 && <MenuDivider />}
            <MenuItem
              disabled={n === 0}
              hint={projects.length === 0 ? 'Make a project on the Projects page first' : undefined}
              onSelect={() => {
                close()
                void run(async () => {
                  await window.amber.chat.moveToProject(ids, null)
                  return `Took ${chats(n)} out of their projects.`
                })
              }}
            >
              Out of any project
            </MenuItem>
          </>
        )}
      </Menu>
      <Menu label="Tag selected chats" className="btn ghost" placement="down" align="right" button={<><TagIcon aria-hidden /> Tag</>}>
        {(close) => (
          <>
            {tags.length > 0 && <MenuLabel>Add a tag to {chats(n)}</MenuLabel>}
            {tags.map((t) => (
              <MenuItem key={t.id} disabled={n === 0} onSelect={() => tag(t.name, close)}>
                {t.name}
              </MenuItem>
            ))}
            {tags.length > 0 && <MenuDivider />}
            <form
              className="tag-new"
              onSubmit={(e) => {
                e.preventDefault()
                if (tagName.trim() && n > 0) tag(tagName, close)
              }}
            >
              <input className="input" value={tagName} maxLength={30} placeholder="New tag" aria-label="New tag for selected chats" onChange={(e) => setTagName(e.target.value)} />
              <button type="submit" className="btn" disabled={!tagName.trim() || n === 0}>
                Add
              </button>
            </form>
          </>
        )}
      </Menu>
      <button
        type="button"
        className="btn ghost"
        disabled={n === 0}
        onClick={() =>
          void run(async () => {
            await window.amber.chat.archive(ids, !archivedView)
            return archivedView ? `Restored ${chats(n)}.` : `Archived ${chats(n)}. Find them under Archived.`
          }, true)
        }
      >
        {archivedView ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {archivedView ? 'Restore' : 'Archive'}
      </button>
      <button
        type="button"
        className="btn ghost"
        disabled={n === 0}
        onClick={() =>
          void run(async () => {
            const result = await window.amber.chat.exportMany(ids)
            return result && `Saved ${result.count === 1 ? '1 Markdown file' : `${result.count} Markdown files`} to ${result.folder}`
          })
        }
      >
        <Download aria-hidden /> Export
      </button>
      <button type="button" className="btn ghost danger" disabled={n === 0} onClick={remove}>
        <Trash aria-hidden /> Delete
      </button>
    </div>
  )
}
