import { app, BrowserWindow, Notification } from 'electron'
import { IPC, type AmberEvent } from '@shared/types'
import { getSettings } from './storage/settings'

let getWindow: () => BrowserWindow | null = () => null

export function initEvents(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
}

/** Pushes an event to every Amber window (the main window and the quick chat window). */
export function emit(event: AmberEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.event, event)
  }
}

/** Pushes an event to the main window only. */
export function emitToMain(event: AmberEvent): void {
  const window = getWindow()
  if (window && !window.isDestroyed()) window.webContents.send(IPC.event, event)
}

/**
 * Whether Amber may show Windows notifications. Automated test runs (an unpackaged build with
 * its own data folder) never do: Electron would otherwise add an "Electron" Start menu shortcut.
 */
export function canNotify(): boolean {
  if (!app.isPackaged && process.env.AMBER_USER_DATA) return false
  return Notification.isSupported()
}

/** A Windows notification, only when you are not looking at Amber (and notifications are on). */
export function notifyIfAway(title: string, body: string): void {
  const window = getWindow()
  const looking = BrowserWindow.getFocusedWindow() !== null || (window && !window.isDestroyed() && window.isVisible() && window.isFocused())
  if (looking || !getSettings().notifications || !canNotify()) return
  const notification = new Notification({ title, body: body.slice(0, 180) })
  notification.on('click', () => {
    const w = getWindow()
    if (w && !w.isDestroyed()) {
      w.show()
      w.focus()
    }
  })
  notification.show()
}
