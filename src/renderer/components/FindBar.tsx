import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'

// Find in this chat (Ctrl + F). Matches are marked with the browser's highlight feature, so the
// messages themselves are never rewritten, and the marks follow the text as React re-renders.

const ALL = 'amber-find'
const CURRENT = 'amber-find-current'

/** Every place the words occur inside the messages' text, in reading order. */
function findRanges(root: HTMLElement, query: string): Range[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  const ranges: Range[] = []
  for (const body of root.querySelectorAll('.message-body')) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
      // KaTeX keeps a hidden copy of each formula for screen readers; matches there can't be shown.
      acceptNode: (node) => (node.parentElement?.closest('.katex-mathml') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.nodeValue ?? '').toLowerCase()
      const length = node.nodeValue?.length ?? 0
      for (let at = text.indexOf(needle); at !== -1 && at + needle.length <= length; at = text.indexOf(needle, at + needle.length)) {
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + needle.length)
        ranges.push(range)
      }
    }
  }
  return ranges
}

function clearHighlights(): void {
  CSS.highlights?.delete(ALL)
  CSS.highlights?.delete(CURRENT)
}

export function FindBar({
  root,
  watch,
  focusKey,
  onClose,
}: {
  /** The element holding the messages. */
  root: RefObject<HTMLElement | null>
  /** Changes whenever the messages do, so matches are looked for again. */
  watch: unknown
  /** Changes when Ctrl + F is pressed again, to put the cursor back in the box. */
  focusKey: number
  onClose(): void
}) {
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<Range[]>([])
  const [current, setCurrent] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  // Scroll only when you search or move, not every time a streaming reply re-renders.
  const jump = useRef(false)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [focusKey])

  useEffect(() => {
    setRanges(root.current ? findRanges(root.current, query.trim()) : [])
  }, [query, watch, root])

  const index = ranges.length ? Math.min(current, ranges.length - 1) : -1

  useEffect(() => {
    if (!CSS.highlights) return
    CSS.highlights.set(ALL, new Highlight(...ranges))
    if (index < 0) return void CSS.highlights.delete(CURRENT)
    CSS.highlights.set(CURRENT, new Highlight(ranges[index]))
    if (jump.current) {
      jump.current = false
      ranges[index].startContainer.parentElement?.scrollIntoView({ block: 'center' })
    }
  }, [ranges, index])

  useEffect(() => clearHighlights, [])

  const move = (step: number): void => {
    if (!ranges.length) return
    jump.current = true
    setCurrent((i) => (Math.min(i, ranges.length - 1) + step + ranges.length) % ranges.length)
  }

  const count = !query.trim() ? '' : ranges.length ? `${index + 1} of ${ranges.length}` : 'No matches'

  return (
    <div className="find-bar" role="search" aria-label="Find in this chat">
      <input
        ref={input}
        className="input"
        value={query}
        placeholder="Find in this chat"
        aria-label="Find in this chat"
        onChange={(e) => {
          jump.current = true
          setCurrent(0)
          setQuery(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            move(e.shiftKey ? -1 : 1)
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
      />
      <span className="find-count" aria-live="polite">
        {count}
      </span>
      <button type="button" className="btn ghost icon" aria-label="Previous match" title="Previous (Shift + Enter)" disabled={!ranges.length} onClick={() => move(-1)}>
        <ChevronUp aria-hidden />
      </button>
      <button type="button" className="btn ghost icon" aria-label="Next match" title="Next (Enter)" disabled={!ranges.length} onClick={() => move(1)}>
        <ChevronDown aria-hidden />
      </button>
      <button type="button" className="btn ghost icon" aria-label="Close find" title="Close (Esc)" onClick={onClose}>
        <X aria-hidden />
      </button>
    </div>
  )
}
