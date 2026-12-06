import { Archive, ArchiveRestore, Download, Pencil, Pin, PinOff, Trash } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { Conversation, Tag } from '@shared/types'
import { TagMenu } from './Tags'

/** The buttons at the end of a chat in the Chats list. Clicks never open the chat itself. */
export function ChatRowActions({
  conversation: c,
  tags,
  onTagsChanged,
  onArchive,
  onPin,
  onExport,
  onRename,
  onDelete,
}: {
  conversation: Conversation
  tags: Tag[]
  onTagsChanged(error?: string): void
  onArchive(): void
  onPin(): void
  onExport(): void
  onRename(): void
  onDelete(): void
}) {
  const only = (action: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    action()
  }
  const archived = c.archivedAt !== null
  const pinned = c.pinnedAt !== null
  return (
    <>
      <span onClick={(e) => e.stopPropagation()}>
        <TagMenu conversation={c} tags={tags} onChanged={onTagsChanged} />
      </span>
      <button
        type="button"
        className="btn ghost icon"
        aria-label={archived ? `Restore ${c.title}` : `Archive ${c.title}`}
        title={archived ? 'Restore to your chats' : 'Archive: hide it from Recents without deleting it'}
        onClick={only(onArchive)}
      >
        {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
      </button>
      {!archived && (
        <button type="button" className="btn ghost icon" aria-label={pinned ? `Unpin ${c.title}` : `Pin ${c.title}`} title={pinned ? 'Unpin' : 'Pin to the top'} onClick={only(onPin)}>
          {pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
        </button>
      )}
      <button type="button" className="btn ghost icon" aria-label={`Export ${c.title}`} title="Export as PDF, Word or Markdown" onClick={only(onExport)}>
        <Download aria-hidden />
      </button>
      <button type="button" className="btn ghost icon" aria-label={`Rename ${c.title}`} onClick={only(onRename)}>
        <Pencil aria-hidden />
      </button>
      <button type="button" className="btn ghost icon danger" aria-label={`Delete ${c.title}`} onClick={only(onDelete)}>
        <Trash aria-hidden />
      </button>
    </>
  )
}
