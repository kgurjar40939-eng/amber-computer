import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { SavedPrompt } from '@shared/types'
import { firstBlank, matchPrompts, slashQuery } from '../lib/slash'

const MAX_SHOWN = 8

/**
 * The saved-prompt list that opens when the message box starts with "/". Used by the main
 * chat and the quick chat. Returns a key handler to call first from the box's onKeyDown
 * (true means the key was used) and the list to render just above the box.
 */
export function useSlashMenu(
  text: string,
  setText: (value: string) => void,
  inputRef: RefObject<HTMLTextAreaElement | null>,
  onInserted?: (el: HTMLTextAreaElement) => void,
): { onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): boolean; menu: ReactNode } {
  const query = slashQuery(text)
  const [prompts, setPrompts] = useState<SavedPrompt[] | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  const open = query !== null && !dismissed

  // Esc hides the list until the "/" is gone; typing "/" again opens it once more.
  useEffect(() => {
    if (query === null) setDismissed(false)
  }, [query])

  // Read fresh each time it opens, so edits made on the Agents page show at once.
  useEffect(() => {
    if (!open) return setPrompts(null)
    let cancelled = false
    void window.amber.prompts
      .list()
      .then((list) => !cancelled && setPrompts(list))
      .catch(() => !cancelled && setPrompts([]))
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => setActive(0), [query])

  const items = open && prompts ? matchPrompts(prompts, query ?? '').slice(0, MAX_SHOWN) : []

  // The first blank is selected in the same render that shows the prompt, so whatever you type
  // next replaces it (a frame later could miss fast typing).
  const insertedRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (insertedRef.current === null || !el || el.value !== insertedRef.current) return
    const [start, end] = firstBlank(insertedRef.current)
    insertedRef.current = null
    el.focus()
    el.setSelectionRange(start, end)
    onInserted?.(el)
  }, [text, inputRef, onInserted])

  const choose = (prompt: SavedPrompt): void => {
    insertedRef.current = prompt.text
    setText(prompt.text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open) return false
    if (e.key === 'Escape') {
      // Keeps Esc from also closing the quick chat window or stopping a reply.
      e.preventDefault()
      e.stopPropagation()
      setDismissed(true)
      return true
    }
    if (!items.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length))
      return true
    }
    if ((e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) || e.key === 'Tab') {
      e.preventDefault()
      choose(items[Math.min(active, items.length - 1)])
      return true
    }
    return false
  }

  const menu =
    open && prompts ? (
      <div className="slash-menu" role="listbox" aria-label="Saved prompts">
        {items.length === 0 ? (
          <p className="slash-empty">No saved prompt matches. Add your own on the Agents page.</p>
        ) : (
          items.map((p, i) => (
            <div
              key={p.id}
              role="option"
              aria-selected={i === active}
              className={`slash-item${i === active ? ' active' : ''}`}
              // mousedown keeps the focus in the message box.
              onMouseDown={(e) => {
                e.preventDefault()
                choose(p)
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="slash-title">{p.title}</span>
              <span className="slash-text">{p.text}</span>
            </div>
          ))
        )}
        <p className="slash-hint">Enter to use it. Words in {'{brackets}'} are blanks to fill in.</p>
      </div>
    ) : null

  return { onKeyDown, menu }
}
