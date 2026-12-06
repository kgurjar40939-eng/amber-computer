import { BrowserWindow, globalShortcut, screen, shell, type WebContents } from 'electron'
import type { QuickHotkey } from '@shared/types'
import { emitToMain } from './events'

// The quick chat window: a small always-on-top Amber that a global shortcut opens from any app.

interface WindowDeps {
  getMain: () => BrowserWindow | null
  showMain: () => void
  preload: string
  /** Loads the renderer into a window, with an optional hash (#quick). */
  load: (window: BrowserWindow, hash?: string) => void
  background: string
}

let deps: WindowDeps | null = null
let quick: BrowserWindow | null = null
let registered: string | null = null

export function initWindows(d: WindowDeps): void {
  deps = d
}

/** Hidden windows that lay out a chat for PDF export, by their page's id. */
const printing = new Map<number, () => void>()

/** True for Amber's own windows; every IPC call is checked against this. */
export function isAmberWindow(contents: WebContents): boolean {
  const main = deps?.getMain()
  return (
    (main !== null && main !== undefined && !main.isDestroyed() && contents === main.webContents) ||
    (quick !== null && !quick.isDestroyed() && contents === quick.webContents) ||
    printing.has(contents.id)
  )
}

/**
 * Lays a chat out in a hidden window (the same page and styles as the chat, with formulas and
 * highlighted code) and prints it to an A4 PDF.
 */
export async function conversationPdf(conversationId: string): Promise<Buffer> {
  if (!deps) throw new Error('Windows not initialised')
  const { load, preload } = deps
  const window = new BrowserWindow({
    show: false,
    width: 820,
    height: 1100,
    backgroundColor: '#ffffff',
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  const id = window.webContents.id
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The chat couldn't be laid out as a PDF in time. Try Word or Markdown instead.")), 30_000)
      printing.set(id, () => {
        clearTimeout(timer)
        resolve()
      })
      window.webContents.once('render-process-gone', () => {
        clearTimeout(timer)
        reject(new Error('The PDF page stopped unexpectedly'))
      })
      load(window, `print=${encodeURIComponent(conversationId)}`)
    })
    return await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.5, bottom: 0.5, left: 0.6, right: 0.6 } })
  } finally {
    printing.delete(id)
    if (!window.isDestroyed()) window.destroy()
  }
}

/** The hidden print page says it has finished laying out the chat. */
export function markPrintReady(contents: WebContents): void {
  printing.get(contents.id)?.()
}

function createQuick(): BrowserWindow {
  if (!deps) throw new Error('Windows not initialised')
  const window = new BrowserWindow({
    width: 660,
    height: 460,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    title: 'Amber quick chat',
    backgroundColor: deps.background,
    webPreferences: { preload: deps.preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  // Clicking anywhere else puts it away, like a launcher.
  window.on('blur', () => window.hide())
  window.on('closed', () => {
    quick = null
  })
  deps.load(window, 'quick')
  return window
}

export function showQuick(): void {
  if (!quick || quick.isDestroyed()) quick = createQuick()
  const cursor = screen.getCursorScreenPoint()
  const { workArea } = screen.getDisplayNearestPoint(cursor)
  const [w] = quick.getSize()
  quick.setPosition(Math.round(workArea.x + (workArea.width - w) / 2), Math.round(workArea.y + workArea.height * 0.18))
  quick.show()
  quick.focus()
}

export function toggleQuick(): void {
  if (quick && !quick.isDestroyed() && quick.isVisible()) quick.hide()
  else showQuick()
}

export function hideQuick(): void {
  if (quick && !quick.isDestroyed()) quick.hide()
}

/** Opens a conversation started in the quick window in the main window. */
export function openInMain(conversationId: string): void {
  hideQuick()
  deps?.showMain()
  emitToMain({ type: 'open-conversation', id: conversationId })
}

/** Registers the global shortcut. Returns false if another app already uses it. */
export function applyHotkey(hotkey: QuickHotkey): boolean {
  if (registered) globalShortcut.unregister(registered)
  registered = null
  if (hotkey === 'off') return true
  const accelerator = hotkey.replace('Ctrl', 'CommandOrControl')
  const ok = globalShortcut.register(accelerator, toggleQuick)
  if (ok) registered = accelerator
  return ok
}

export function disposeWindows(): void {
  globalShortcut.unregisterAll()
  registered = null
  if (quick && !quick.isDestroyed()) quick.destroy()
  quick = null
}
