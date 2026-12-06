import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app, dialog, ipcMain, Notification, session, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { CLOUD_PROVIDER_IDS } from '@shared/settings'
import { cancelOllamaInstall, installOllama } from './ai/ollamaInstall'
import { TAVILY_SECRET } from './ai/webSearch'
import {
  addProjectDocument,
  createProject,
  listProjects,
  projectConversations,
  removeProject,
  removeProjectDocument,
  updateProject,
} from './chat/projects'
import { checkStep, draftSteps, emergencyStopAutomation, runStep } from './system/automation'
import { codingAgents, handOff } from './system/codingAgents'
import { extractGrantedDocument, extractPdfSections, listFolder, readGrantedFile, summariseFile } from './system/files'
import { applyHotkey, hideQuick, isAmberWindow, markPrintReady, openInMain } from './windows'
import { addGrant, removeGrant, resolveGranted } from './system/permissions'
import { TEXT_EXTENSIONS } from './system/textTools'
import {
  IPC,
  type AppInfo,
  type AutomationStep,
  type ChatDateFilter,
  type ChatFilter,
  type CodingAgent,
  type CloudProviderId,
  type HermesCommand,
  type MemoryCategory,
  type PickedModel,
  type ProviderInfo,
  type RewriteStyle,
  type Settings,
} from '@shared/types'
import { CLOUD, listCloudModels, secretName, testCloud } from './ai/cloud'
import { COST_NOTES, costClass } from './ai/costPolicy'
import {
  catalog,
  deleteModel,
  modelDetails,
  ollamaProvider,
  ollamaStatus,
  pullModel,
  startOllama,
  stopOllama,
} from './ai/ollama'
import { clearProviderState, readProviderState } from './ai/providerState'
import { currentStatus, pushStatus, rememberOpenRouterModels, setPaused } from './ai/router'
import {
  discardTemporaryChat,
  editMessage,
  getConversation,
  regenerate,
  removeAllConversations,
  removeConversation,
  removeConversations,
  renameConversation,
  saveConversationToObsidian,
  sendMessage,
  stopAll,
  stopGeneration,
} from './chat/conversations'
import { applyTag, archiveChats, chatModels, deleteTag, moveChatsToProject, listConversations, listTags, pinChat, removeTagFrom, renameTag, starredReplies, starReply } from './chat/chatList'
import { exportConversation, exportConversations } from './chat/export'
import { REWRITE_STYLES, rewriteReply } from './chat/rewrite'
import { keepVersion, showVersion } from './chat/versions'
import { imageDataUrl } from './chat/images'
import { addMemory, listMemories, removeAllMemories, removeMemory, updateMemory } from './chat/memory'
import { addPrompt, listPrompts, removePrompt, updatePrompt } from './chat/prompts'
import { SELECTABLE_PRESETS } from './chat/presets'
import { canNotify, emit } from './events'
import {
  clearHermesMemory,
  emergencyStop,
  hermesMemory,
  hermesStatus,
  runHermesCommand,
  startHermes,
  stopHermes,
  stopHermesOnExit,
} from './hermes/hermes'
import {
  appendDaily,
  clearIndex,
  createNote,
  indexVault,
  knownVaults,
  openNote,
  searchNotes,
  setVault,
  stopWatcher,
  vaultStatus,
} from './obsidian/vault'
import { closeDatabase, databaseDiagnostics, logActivity, recentActivity } from './storage/db'
import { forgetSecretCache, hasSecret, setSecret } from './storage/secrets'
import { getSettings, onSettingsChanged, updateSettings } from './storage/settings'
import { hardwareInfo } from './system/hardware'
import { registerJobHandlers } from './jobs'
import { installVoice, pushAudio, restartVoiceIfRunning, setVoiceMuted, startVoice, stopVoice, voiceStatus } from './voice/host'

const appInfo = (): AppInfo => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  node: process.versions.node,
  dataDir: app.getPath('userData'),
  packaged: app.isPackaged,
})

// Everything Amber itself writes into its data folder. The same folder also holds Chromium's
// own profile files, which stay locked while the app runs; those are cleared through the
// session API instead.
const APP_DATA_ENTRIES = [
  'settings.json',
  'settings.json.tmp',
  'amber.db',
  'amber.db-wal',
  'amber.db-shm',
  'amber-jobs.db',
  'amber-jobs.db-wal',
  'amber-jobs.db-shm',
  'secrets.bin',
  'voice',
  'hermes',
  'backups',
  'logs',
]

async function deleteAllData(window: BrowserWindow): Promise<boolean> {
  const dataDir = app.getPath('userData')
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    title: 'Delete all Amber data',
    message: 'Delete everything Amber has stored on this computer?',
    detail: `This removes Amber's settings, conversations, memories, saved keys, the Obsidian index, the voice engine and Amber's Hermes home from ${dataDir}, clears the app cache and restarts Amber. Your Obsidian notes are not touched. It cannot be undone.`,
    buttons: ['Delete and restart', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
  })
  if (response !== 0) return false
  // Safety: only ever wipe Amber's own folder, never a path that was misconfigured.
  if (basename(dataDir).toLowerCase() !== app.name.toLowerCase()) {
    throw new Error(`Refusing to delete ${dataDir}: it is not Amber's data folder`)
  }
  stopAll()
  stopVoice()
  stopWatcher()
  stopHermesOnExit()
  emergencyStopAutomation()
  closeDatabase()
  forgetSecretCache()
  for (const entry of APP_DATA_ENTRIES) {
    await rm(join(dataDir, entry), { recursive: true, force: true })
  }
  await session.defaultSession.clearStorageData()
  await session.defaultSession.clearCache()
  app.relaunch()
  app.exit(0)
  return true
}

function applyLoginItem(settings: Settings): void {
  // In development the executable is Electron itself; registering that would be wrong.
  if (!app.isPackaged) return
  app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, name: app.name })
}

// ---------------------------------------------------------------- argument checks

function str(value: unknown, name: string, max = 10_000): string {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${name} must be text`)
  return value
}

function int(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${name} must be a whole number`)
  return value
}

function providerId(value: unknown): CloudProviderId {
  if (typeof value !== 'string' || !(CLOUD_PROVIDER_IDS as string[]).includes(value)) throw new Error('Unknown provider')
  return value as CloudProviderId
}

/** Up to 500 conversation ids, as sent for actions on several chats at once. */
function idList(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error('Choose up to 500 chats')
  return value.map((id) => str(id, 'Conversation id', 100))
}

/** A chat-list filter from the window, keeping only fields Amber knows, with sane values. */
function chatFilter(value: unknown): ChatFilter {
  const f = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const optional = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null)
  const dates: ChatDateFilter[] = ['today', 'week', 'month', 'older']
  return {
    archived: f.archived === true,
    tagId: optional(f.tagId),
    date: dates.includes(f.date as ChatDateFilter) ? (f.date as ChatDateFilter) : null,
    model: optional(f.model),
    projectId: optional(f.projectId),
    has: f.has === 'documents' || f.has === 'pictures' ? f.has : null,
  }
}

/** The second model for a comparison: Ollama or a known online service, with a plain model name. */
function pickedModel(value: unknown): PickedModel | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  const provider = v.provider === 'ollama' ? 'ollama' : providerId(v.provider)
  return { provider, model: provider === 'ollama' ? modelName(v.model) : str(v.model, 'Model', 200), label: str(v.label ?? '', 'Name', 100) }
}

const MEMORY_CATEGORIES: MemoryCategory[] = ['profile', 'preference', 'project', 'fact']
function category(value: unknown): MemoryCategory {
  if (!MEMORY_CATEGORIES.includes(value as MemoryCategory)) throw new Error('Unknown memory category')
  return value as MemoryCategory
}

/** Ollama model names: letters, digits and a few separators only (no spaces, no URLs). */
function modelName(value: unknown): string {
  const name = str(value, 'Model name', 200).trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(name)) throw new Error('That is not a valid model name')
  return name
}

// ---------------------------------------------------------------- providers

async function providerList(): Promise<ProviderInfo[]> {
  const s = getSettings()
  return Promise.all(
    CLOUD_PROVIDER_IDS.map(async (id) => {
      const p = s.providers[id]
      return {
        id,
        name: CLOUD[id].name,
        hasKey: await hasSecret(secretName(id)),
        enabled: p.enabled,
        freeConfirmed: p.freeConfirmed,
        model: p.model,
        cost: costClass(id, p.model, s),
        costNote: COST_NOTES[id],
        needsFreeConfirmation: CLOUD[id].needsFreeConfirmation,
        state: readProviderState(id),
      }
    }),
  )
}

const pulls = new Map<string, AbortController>()

export function registerIpc(getWindow: () => BrowserWindow | null): void {
  /** Every channel only answers Amber's own windows (the main window and the quick chat window). */
  const fromMainWindow = (event: IpcMainInvokeEvent | Electron.IpcMainEvent): boolean => isAmberWindow(event.sender)
  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromMainWindow(event)) throw new Error('Unexpected sender')
      return fn(...args)
    })
  }

  // ---- app
  handle(IPC.appInfo, () => appInfo())
  handle(IPC.appOpenDataDir, async () => {
    const error = await shell.openPath(app.getPath('userData'))
    if (error) throw new Error(error)
  })
  handle(IPC.appDeleteAllData, () => {
    const window = getWindow()
    if (!window) throw new Error('Unexpected sender')
    return deleteAllData(window)
  })
  handle(IPC.appNotifyTest, () => {
    if (!getSettings().notifications || !canNotify()) return
    new Notification({ title: 'Amber', body: 'Notifications are working.' }).show()
  })
  handle(IPC.appOpenExternal, async (url) => {
    const target = str(url, 'Link', 4000)
    if (!/^(https?:|obsidian:)/i.test(target)) throw new Error('Only web and Obsidian links can be opened')
    await shell.openExternal(target)
  })
  handle(IPC.appActivity, (limit) => recentActivity(typeof limit === 'number' ? limit : 100))

  // ---- settings
  handle(IPC.settingsGet, () => getSettings())
  handle(IPC.settingsSet, (patch) => {
    if (typeof patch !== 'object' || patch === null) throw new Error('Settings patch must be an object')
    // Folder grants only change through files:addGrant / files:removeGrant, which check them.
    const { files: _ignored, ...rest } = patch as Record<string, unknown>
    void _ignored
    return updateSettings(rest)
  })
  onSettingsChanged((settings, previous) => {
    emit({ type: 'settings', settings })
    applyLoginItem(settings)
    if (settings.quick.hotkey !== previous.quick.hotkey) applyHotkey(settings.quick.hotkey)
    if (settings.voice.language !== previous.voice.language) restartVoiceIfRunning()
    if (settings.obsidian.exclusions.join('\n') !== previous.obsidian.exclusions.join('\n')) void indexVault()
    void pushStatus()
  })

  // ---- system & status
  handle(IPC.systemHardware, () => hardwareInfo())
  handle(IPC.systemDiagnostics, () => ({ database: databaseDiagnostics() }))
  handle(IPC.statusGet, () => currentStatus())
  handle(IPC.statusSetPaused, async (paused) => {
    if (typeof paused !== 'boolean') throw new Error('paused must be true or false')
    setPaused(paused)
    if (paused) {
      stopAll()
      stopVoice()
      emergencyStopAutomation()
      await stopHermes()
    }
    return currentStatus()
  })

  // ---- chat
  handle(IPC.chatList, (query, filter) => listConversations(typeof query === 'string' ? query.slice(0, 200) : '', chatFilter(filter)))
  handle(IPC.chatGet, (id) => getConversation(str(id, 'Conversation id', 100)))
  handle(IPC.chatSend, (request) => {
    if (typeof request !== 'object' || request === null) throw new Error('Bad request')
    const r = request as Record<string, unknown>
    return sendMessage({
      conversationId: typeof r.conversationId === 'string' ? r.conversationId : null,
      text: str(r.text, 'Message', 20_000),
      via: r.via === 'voice' ? 'voice' : 'text',
      target: r.target === 'hermes' ? 'hermes' : 'amber',
      documents: Array.isArray(r.documents) ? (r.documents as never[]) : [],
      webSearch: r.webSearch === true,
      study: r.study === true,
      images: Array.isArray(r.images) ? (r.images as never[]) : [],
      projectId: typeof r.projectId === 'string' ? r.projectId : null,
      temporary: r.temporary === true,
      compareWith: pickedModel(r.compareWith),
    })
  })
  handle(IPC.chatDiscard, (id) => discardTemporaryChat(str(id, 'Conversation id', 100)))
  handle(IPC.chatStar, (id, starred) => starReply(str(id, 'Message id', 100), starred === true))
  handle(IPC.chatStarred, () => starredReplies())
  handle(IPC.chatPin, (id, pinned) => pinChat(str(id, 'Conversation id', 100), pinned === true))
  handle(IPC.chatArchive, (ids, archived) => archiveChats(idList(ids), archived === true))
  handle(IPC.chatModels, () => chatModels())
  handle(IPC.chatMove, (ids, projectId) => moveChatsToProject(idList(ids), projectId === null ? null : str(projectId, 'Project id', 100)))
  handle(IPC.chatExportMany, (ids) => exportConversations(idList(ids), getWindow()))
  handle(IPC.chatRemoveMany, (ids) => removeConversations(idList(ids)))
  handle(IPC.chatStop, (id) => stopGeneration(str(id, 'Conversation id', 100)))
  const answerOptions = (o: unknown): { webSearch: boolean; study: boolean } => {
    const r = (typeof o === 'object' && o !== null ? o : {}) as Record<string, unknown>
    return { webSearch: r.webSearch === true, study: r.study === true }
  }
  handle(IPC.chatRegenerate, (id, options) => regenerate(str(id, 'Conversation id', 100), answerOptions(options)))
  handle(IPC.chatEdit, (id, messageId, text, options) =>
    editMessage(str(id, 'Conversation id', 100), str(messageId, 'Message id', 100), str(text, 'Message', 20_000), answerOptions(options)),
  )
  handle(IPC.chatShowVersion, (id, messageId) => showVersion(str(id, 'Conversation id', 100), str(messageId, 'Message id', 100)))
  handle(IPC.chatKeepVersion, (id, keepId, discardId) =>
    keepVersion(str(id, 'Conversation id', 100), str(keepId, 'Message id', 100), str(discardId, 'Message id', 100)),
  )
  handle(IPC.chatRewrite, (id, messageId, style) => {
    if (!REWRITE_STYLES.includes(style as RewriteStyle)) throw new Error('Unknown kind of rewrite')
    return rewriteReply(str(id, 'Conversation id', 100), str(messageId, 'Message id', 100), style as RewriteStyle)
  })
  handle(IPC.chatImage, (id) => imageDataUrl(str(id, 'Picture id', 100)))
  handle(IPC.chatExport, (id) => exportConversation(str(id, 'Conversation id', 100), getWindow()))
  // Only the hidden page that lays out a chat for PDF export can say it is ready.
  ipcMain.handle(IPC.printReady, (event) => markPrintReady(event.sender))
  handle(IPC.chatRename, (id, title) => renameConversation(str(id, 'Conversation id', 100), str(title, 'Title', 200)))
  handle(IPC.chatRemove, (id) => removeConversation(str(id, 'Conversation id', 100)))
  handle(IPC.chatRemoveAll, () => removeAllConversations())
  handle(IPC.chatSaveToObsidian, (id) => saveConversationToObsidian(str(id, 'Conversation id', 100)))
  handle(IPC.chatPresets, () => SELECTABLE_PRESETS)

  // ---- models (Ollama)
  handle(IPC.modelsStatus, () => ollamaStatus())
  handle(IPC.modelsStart, async () => {
    const status = await startOllama()
    void pushStatus()
    return status
  })
  handle(IPC.modelsStop, async () => {
    const status = await stopOllama()
    void pushStatus()
    return status
  })
  handle(IPC.modelsPull, (name) => {
    const model = modelName(name)
    if (pulls.has(model)) return
    const controller = new AbortController()
    pulls.set(model, controller)
    logActivity('models', `Download started: ${model}`)
    let last = 0
    void pullModel(
      model,
      (p) => {
        if (Date.now() - last < 250) return
        last = Date.now()
        emit({ type: 'models:pull', name: model, status: p.status, completed: p.completed, total: p.total, done: false, error: null })
      },
      controller.signal,
    )
      .then(() => {
        logActivity('models', `Downloaded ${model}`)
        emit({ type: 'models:pull', name: model, status: 'success', completed: null, total: null, done: true, error: null })
      })
      .catch((error: unknown) => {
        const message = controller.signal.aborted ? 'Cancelled' : error instanceof Error ? error.message : String(error)
        emit({ type: 'models:pull', name: model, status: 'failed', completed: null, total: null, done: true, error: message })
      })
      .finally(() => pulls.delete(model))
  })
  handle(IPC.modelsCancelPull, (name) => pulls.get(modelName(name))?.abort())
  handle(IPC.modelsRemove, async (name) => {
    const model = modelName(name)
    await deleteModel(model)
    logActivity('models', `Deleted ${model}`)
    return ollamaStatus()
  })
  handle(IPC.modelsDetails, (name) => modelDetails(modelName(name)))
  handle(IPC.modelsCatalog, async () => catalog((await hardwareInfo()).ramTotalBytes))
  handle(IPC.modelsBenchmark, async (name) => {
    const model = modelName(name)
    const result = await ollamaProvider.chat(
      { model, messages: [{ role: 'user', content: 'Write three short sentences about the sea.' }], numCtx: 2048 },
      () => undefined,
      AbortSignal.timeout(180_000),
    )
    return result.tokensPerSecond ?? 0
  })

  // ---- cloud providers
  handle(IPC.providersList, () => providerList())
  handle(IPC.providersSetKey, async (id, key) => {
    const pid = providerId(id)
    const value = key === null ? null : str(key, 'API key', 500).trim()
    await setSecret(secretName(pid), value || null)
    clearProviderState(pid)
    logActivity('providers', `${CLOUD[pid].name} key ${value ? 'saved' : 'removed'}`)
    void pushStatus()
    return providerList()
  })
  handle(IPC.providersTest, async (id) => {
    const pid = providerId(id)
    const result = await testCloud(pid)
    if (result.ok) clearProviderState(pid)
    void pushStatus()
    return result
  })
  handle(IPC.providersModels, async (id) => {
    const pid = providerId(id)
    const models = await listCloudModels(pid)
    if (pid === 'openrouter') rememberOpenRouterModels(models)
    return models
  })

  // ---- memory
  handle(IPC.memoryList, () => listMemories())
  handle(IPC.memoryAdd, (text, cat) => addMemory(str(text, 'Memory', 1000), category(cat)))
  handle(IPC.memoryUpdate, (id, patch) => {
    const p = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<string, unknown>
    return updateMemory(int(id, 'Memory id'), {
      text: p.text === undefined ? undefined : str(p.text, 'Memory', 1000),
      category: p.category === undefined ? undefined : category(p.category),
      pinned: typeof p.pinned === 'boolean' ? p.pinned : undefined,
    })
  })
  handle(IPC.memoryRemove, (id) => removeMemory(int(id, 'Memory id')))
  handle(IPC.memoryRemoveAll, () => removeAllMemories())

  // ---- Obsidian
  handle(IPC.obsidianKnownVaults, () => knownVaults())
  handle(IPC.obsidianChooseVault, async () => {
    const window = getWindow()
    const result = await dialog.showOpenDialog(window!, { title: 'Choose your Obsidian vault folder', properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return vaultStatus()
    return setVault(result.filePaths[0])
  })
  handle(IPC.obsidianSetVault, (path) => setVault(path === null ? null : str(path, 'Folder', 1000)))
  handle(IPC.obsidianStatus, () => vaultStatus())
  handle(IPC.obsidianReindex, () => indexVault())
  handle(IPC.obsidianSearch, (query) => searchNotes(str(query, 'Search', 500), 30))
  handle(IPC.obsidianOpen, (path) => openNote(str(path, 'Note path', 1000)))
  handle(IPC.obsidianCreateNote, (title, body) => createNote(str(title, 'Title', 200), str(body, 'Note', 200_000)))
  handle(IPC.obsidianAppendDaily, (text) => appendDaily(str(text, 'Text', 20_000)))
  handle(IPC.obsidianClearIndex, () => clearIndex())

  // ---- voice
  handle(IPC.voiceStatus, () => voiceStatus())
  handle(IPC.voiceInstall, () => installVoice())
  handle(IPC.voiceStart, () => startVoice())
  handle(IPC.voiceStop, () => stopVoice())
  ipcMain.on(IPC.voiceAudio, (event, samples: unknown) => {
    if (fromMainWindow(event) && samples instanceof Float32Array && samples.length <= 48_000) pushAudio(samples)
  })
  ipcMain.on(IPC.voiceMuted, (event, muted: unknown) => {
    if (fromMainWindow(event) && typeof muted === 'boolean') setVoiceMuted(muted)
  })

  // ---- Hermes
  handle(IPC.hermesStatus, () => hermesStatus())
  handle(IPC.hermesStart, () => startHermes())
  handle(IPC.hermesStop, () => stopHermes())
  handle(IPC.hermesEmergencyStop, () => emergencyStop())
  handle(IPC.hermesMemory, () => hermesMemory())
  handle(IPC.hermesClearMemory, () => clearHermesMemory())
  handle(IPC.hermesRun, (command) => {
    const allowed: HermesCommand[] = ['skills', 'cron', 'version', 'doctor']
    if (!allowed.includes(command as HermesCommand)) throw new Error('Unknown command')
    return runHermesCommand(command as HermesCommand)
  })

  // ---- files (read-only, granted folders only)
  handle(IPC.filesAddGrant, async (path) => {
    if (path !== null) return addGrant(str(path, 'Folder', 1000))
    const result = await dialog.showOpenDialog(getWindow()!, { title: 'Grant Amber access to a folder', properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return getSettings().files.grants
    return addGrant(result.filePaths[0])
  })
  handle(IPC.filesRemoveGrant, (path) => removeGrant(str(path, 'Folder', 1000)))
  handle(IPC.filesList, (folder) => listFolder(str(folder, 'Folder', 1000)))
  handle(IPC.filesRead, (path) => readGrantedFile(str(path, 'File', 1000)))
  handle(IPC.filesSummarise, (path) => summariseFile(str(path, 'File', 1000)))
  handle(IPC.filesPick, async () => {
    const grants = getSettings().files.grants
    const result = await dialog.showOpenDialog(getWindow()!, {
      title: 'Attach a file from a granted folder',
      defaultPath: grants[0],
      properties: ['openFile'],
      filters: [{ name: 'Text, code and PDF', extensions: [...TEXT_EXTENSIONS].map((e) => e.slice(1)).concat('pdf') }],
    })
    if (result.canceled || !result.filePaths[0]) return null
    return resolveGranted(result.filePaths[0])
  })

  // ---- automation (permission layer: proposals only; each step runs on your click)
  const toStep = (value: unknown): AutomationStep => {
    if (typeof value !== 'object' || value === null) throw new Error('Bad step')
    const s = value as Record<string, unknown>
    const opt = (k: string, max: number): string | undefined => (s[k] === undefined ? undefined : str(s[k], k, max))
    return {
      id: str(s.id, 'id', 100),
      type: str(s.type, 'type', 20) as AutomationStep['type'],
      why: opt('why', 1000) ?? '',
      command: opt('command', 4000),
      cwd: opt('cwd', 1000),
      url: opt('url', 2000),
      path: opt('path', 1000),
      content: opt('content', 1_000_000),
      message: opt('message', 300),
      blocked: null,
    }
  }
  handle(IPC.automationDraft, (task) => draftSteps(str(task, 'Task', 2000)))
  handle(IPC.automationRun, (step) => runStep(toStep(step)))
  handle(IPC.automationCheck, (step) => checkStep(toStep(step)))
  handle(IPC.automationStop, () => emergencyStopAutomation())

  // ---- documents and projects
  handle(IPC.filesExtract, (path) => extractGrantedDocument(str(path, 'File', 1000)))
  handle(IPC.documentsExtractPdf, (path) => extractPdfSections(str(path, 'File', 1000)))
  handle(IPC.projectsList, () => listProjects())
  handle(IPC.projectsCreate, (name) => createProject(str(name, 'Name', 200)))
  handle(IPC.projectsUpdate, (id, patch) => {
    const p = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<string, unknown>
    return updateProject(str(id, 'Project id', 100), {
      name: p.name === undefined ? undefined : str(p.name, 'Name', 200),
      instructions: p.instructions === undefined ? undefined : str(p.instructions, 'Instructions', 6000),
    })
  })
  handle(IPC.projectsRemove, (id) => removeProject(str(id, 'Project id', 100)))
  handle(IPC.projectsAddDocument, (id, doc) => addProjectDocument(str(id, 'Project id', 100), doc))
  handle(IPC.projectsRemoveDocument, (id, docId) => removeProjectDocument(str(id, 'Project id', 100), str(docId, 'Document id', 100)))
  handle(IPC.projectsConversations, (id) => projectConversations(str(id, 'Project id', 100)))

  // ---- quick chat window
  ipcMain.on(IPC.quickHide, (event) => {
    if (fromMainWindow(event)) hideQuick()
  })
  ipcMain.on(IPC.quickOpenInMain, (event, id: unknown) => {
    if (fromMainWindow(event) && typeof id === 'string' && id.length < 100) openInMain(id)
  })

  // ---- first-run setup and web search
  handle(IPC.setupInstallOllama, () => installOllama())
  handle(IPC.setupCancelInstall, () => cancelOllamaInstall())
  handle(IPC.webHasKey, () => hasSecret(TAVILY_SECRET))
  handle(IPC.webSetKey, async (key) => {
    const value = key === null ? null : str(key, 'API key', 300).trim()
    await setSecret(TAVILY_SECRET, value || null)
    logActivity('web', `Tavily key ${value ? 'saved' : 'removed'}`)
    return hasSecret(TAVILY_SECRET)
  })

  // ---- tags on chats
  handle(IPC.tagsList, () => listTags())
  handle(IPC.tagsApply, (ids, name) => applyTag(idList(ids), str(name, 'Tag', 200)))
  handle(IPC.tagsUnapply, (ids, tagId) => removeTagFrom(idList(ids), str(tagId, 'Tag id', 100)))
  handle(IPC.tagsRename, (tagId, name) => renameTag(str(tagId, 'Tag id', 100), str(name, 'Tag', 200)))
  handle(IPC.tagsRemove, (tagId) => deleteTag(str(tagId, 'Tag id', 100)))

  // ---- saved prompts ("/" in the message box)
  handle(IPC.promptsList, () => listPrompts())
  handle(IPC.promptsAdd, (title, text) => addPrompt(str(title, 'Name', 200), str(text, 'Prompt', 10_000)))
  handle(IPC.promptsUpdate, (id, patch) => {
    const p = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<string, unknown>
    return updatePrompt(str(id, 'Prompt id', 100), {
      title: p.title === undefined ? undefined : str(p.title, 'Name', 200),
      text: p.text === undefined ? undefined : str(p.text, 'Prompt', 10_000),
    })
  })
  handle(IPC.promptsRemove, (id) => removePrompt(str(id, 'Prompt id', 100)))

  // ---- coding-agent hand-offs
  handle(IPC.agentsCoding, () => codingAgents())
  handle(IPC.agentsHandOff, (id, folder, prompt) => {
    if (!['claude', 'codex', 'opencode'].includes(id as string)) throw new Error('Unknown agent')
    return handOff(id as CodingAgent['id'], str(folder, 'Folder', 1000), str(prompt, 'Prompt', 20_000))
  })

  // ---- jobs (the agent core, src/agent)
  registerJobHandlers(handle, IPC, getWindow)
}
