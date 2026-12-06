import { join } from 'node:path'
import { app, BrowserWindow, Menu, nativeImage, screen, session, shell, Tray } from 'electron'
import { stopOllamaOnExit } from './ai/ollama'
import { isPaused, pushStatus, setPaused } from './ai/router'
import { stopAll } from './chat/conversations'
import { initEvents } from './events'
import { hermesStatus, stopHermesOnExit } from './hermes/hermes'
import { registerIpc } from './ipc'
import { startJobs, stopJobs } from './jobs'
import { resumeVault, stopWatcher } from './obsidian/vault'
import { onServiceChange } from './services'
import { closeDatabase, openDatabase } from './storage/db'
import { emergencyStopAutomation } from './system/automation'
import { getSettings, loadSettings, onSettingsChanged, updateSettings } from './storage/settings'
import { initVoiceStatus, stopVoice } from './voice/host'
import { applyHotkey, disposeWindows, initWindows, isAmberWindow } from './windows'

// Amber keeps its own data folder (%APPDATA%\Amber Computer), so it never opens another app's files.
app.setName('Amber Computer')
app.setPath('userData', join(app.getPath('appData'), 'Amber Computer'))
// Lets the automated tests run against a throw-away data folder.
if (process.env.AMBER_USER_DATA) app.setPath('userData', process.env.AMBER_USER_DATA)

const BRAND_INK = '#0F1412'
const BRAND_TEXT = '#E8EDEA'
/** Window background and title-bar colours for each theme (the bar's buttons are drawn by Windows). */
const THEME_COLOURS = { dark: { background: BRAND_INK, symbol: BRAND_TEXT }, light: { background: '#F3F4F6', symbol: '#0F172A' } } as const
const iconPath = (name: string): string => join(__dirname, '../../resources', name)

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

/** A saved position is only reused if it is still on a connected screen (monitors get unplugged). */
function visiblePosition(x?: number, y?: number, width = 0, height = 0): { x?: number; y?: number } {
  if (x === undefined || y === undefined) return {}
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) => {
    const overlapX = Math.min(x + width, a.x + a.width) - Math.max(x, a.x)
    const overlapY = Math.min(y + height, a.y + a.height) - Math.max(y, a.y)
    return overlapX >= 100 && overlapY >= 100
  })
  return onScreen ? { x, y } : {}
}

function createMainWindow(): BrowserWindow {
  const { window: state } = getSettings()
  const colours = THEME_COLOURS[getSettings().theme]
  const window = new BrowserWindow({
    title: 'Amber Computer',
    width: state.width,
    height: state.height,
    ...visiblePosition(state.x, state.y, state.width, state.height),
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: colours.background,
    icon: iconPath('icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: colours.background, symbolColor: colours.symbol, height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  window.once('ready-to-show', () => {
    if (state.maximized) window.maximize()
    window.show()
  })

  // Links from the UI open in the default browser, never inside Amber.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Amber never navigates away from its own page.
  window.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (!url.startsWith('file://') && !(devUrl && url.startsWith(devUrl))) event.preventDefault()
  })

  window.on('close', (event) => {
    if (!quitting && getSettings().closeToTray) {
      event.preventDefault()
      window.hide()
      return
    }
    updateSettings({ window: { ...window.getNormalBounds(), maximized: window.isMaximized() } })
  })

  window.on('closed', () => {
    mainWindow = null
  })

  loadRenderer(window)
  return window
}

/** The same page serves the main window and (with #quick) the quick chat window. */
function loadRenderer(window: BrowserWindow, hash?: string): void {
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(hash ? `${process.env.ELECTRON_RENDERER_URL}#${hash}` : process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
  }
}

function showMainWindow(): void {
  if (!mainWindow) mainWindow = createMainWindow()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function buildTrayMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: 'Open Amber', click: showMainWindow },
    {
      label: isPaused() ? 'Resume Amber' : 'Pause Amber',
      click: () => {
        const pause = !isPaused()
        setPaused(pause)
        if (pause) {
          stopAll()
          stopVoice()
        }
        tray?.setContextMenu(buildTrayMenu())
      },
    },
    { type: 'separator' },
    { label: 'Quit Amber', click: () => app.quit() },
  ])
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(iconPath('tray.ico')))
  tray.setToolTip('Amber Computer')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', showMainWindow)
}

/** Only Amber's own windows may use the microphone; every other permission is refused. */
function restrictPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === 'media' && isAmberWindow(webContents))
  })
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return permission === 'media' && webContents !== null && isAmberWindow(webContents)
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showMainWindow)
  // Windows shows one Start menu entry per app ID. Development and test runs use their own ID
  // so a shortcut Electron creates for them can never hide the installed Amber.
  app.setAppUserModelId(app.isPackaged ? 'app.amber.computer' : 'app.amber.computer.dev')
  Menu.setApplicationMenu(null)

  app.whenReady().then(() => {
    loadSettings()
    openDatabase()
    initEvents(() => mainWindow)
    onServiceChange(() => {
      void pushStatus()
      tray?.setContextMenu(buildTrayMenu())
    })
    restrictPermissions()
    initWindows({
      getMain: () => mainWindow,
      showMain: showMainWindow,
      preload: join(__dirname, '../preload/index.js'),
      load: loadRenderer,
      background: BRAND_INK,
    })
    registerIpc(() => mainWindow)
    // The title bar follows the theme when it is changed in Settings.
    onSettingsChanged((settings, previous) => {
      if (settings.theme === previous.theme || !mainWindow || mainWindow.isDestroyed()) return
      const c = THEME_COLOURS[settings.theme]
      mainWindow.setTitleBarOverlay({ color: c.background, symbolColor: c.symbol, height: 40 })
      mainWindow.setBackgroundColor(c.background)
    })
    startJobs()
    mainWindow = createMainWindow()
    createTray()
    applyHotkey(getSettings().quick.hotkey)
    resumeVault()
    initVoiceStatus()
    void hermesStatus().catch(() => undefined)
  })

  app.on('before-quit', () => {
    quitting = true
  })
  // Safe shutdown: abort streams, stop every process Amber started, close the database.
  app.on('will-quit', () => {
    disposeWindows()
    stopAll()
    emergencyStopAutomation()
    stopVoice()
    stopHermesOnExit()
    stopOllamaOnExit()
    stopWatcher()
    tray?.destroy()
    stopJobs()
    closeDatabase()
  })
  // The tray keeps Amber alive when close-to-tray is on; otherwise closing the window quits.
  app.on('window-all-closed', () => {
    if (!getSettings().closeToTray) app.quit()
  })
}
