import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A button that opens a small menu above or below it. It opens the other way when there is more
 * room there, and never runs past the title bar or the bottom of the window. Closes on Escape,
 * on a click outside, and after choosing an item. Arrow keys move between items.
 */
export function Menu({
  label,
  button,
  children,
  align = 'left',
  placement = 'up',
  className = '',
  title,
}: {
  label: string
  button: ReactNode
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  placement?: 'up' | 'down'
  className?: string
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = (): void => setOpen(false)
  const [side, setSide] = useState(placement)
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined)

  useLayoutEffect(() => {
    if (!open || !root.current || !panel.current) return
    const rect = root.current.getBoundingClientRect()
    const top = (document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0) + 8
    const above = rect.top - top - 8
    const below = window.innerHeight - rect.bottom - 16
    const preferred = placement === 'up' ? above : below
    const other = placement === 'up' ? below : above
    const flip = panel.current.scrollHeight > preferred && other > preferred
    setSide(flip ? (placement === 'up' ? 'down' : 'up') : placement)
    setMaxHeight(Math.max(120, Math.floor(flip ? other : preferred)))
  }, [open, placement])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])]
        if (!items.length) return
        e.preventDefault()
        const i = items.indexOf(document.activeElement as HTMLElement)
        const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
        items[next].focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="menu-root" ref={root}>
      <button
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={title}
        onClick={() => setOpen((o) => !o)}
      >
        {button}
      </button>
      {open && (
        <div ref={panel} role="menu" aria-label={label} className={`menu menu-${side} menu-${align}`} style={maxHeight ? { maxHeight } : undefined}>
          {children(close)}
        </div>
      )}
    </div>
  )
}

export function MenuItem({
  onSelect,
  children,
  hint,
  checked,
  disabled,
  icon,
}: {
  onSelect(): void
  children: ReactNode
  hint?: ReactNode
  checked?: boolean
  disabled?: boolean
  icon?: ReactNode
}) {
  return (
    <button type="button" role="menuitem" className={`menu-item${checked ? ' checked' : ''}`} disabled={disabled} onClick={onSelect}>
      <span className="menu-icon" aria-hidden>
        {icon}
      </span>
      <span className="menu-text">
        <span>{children}</span>
        {hint && <span className="menu-hint">{hint}</span>}
      </span>
      {checked !== undefined && <span className={`menu-check${checked ? ' on' : ''}`} aria-label={checked ? 'selected' : undefined} />}
    </button>
  )
}

export const MenuDivider = (): ReactNode => <div className="menu-divider" role="separator" />
export const MenuLabel = ({ children }: { children: ReactNode }): ReactNode => <div className="menu-label">{children}</div>
