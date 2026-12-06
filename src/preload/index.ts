import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC, type AmberApi, type AmberEvent } from '@shared/types'

// The main process returns exactly the types AmberApi declares (see src/main/ipc.ts).
const invoke = (channel: string, ...args: unknown[]): Promise<never> => ipcRenderer.invoke(channel, ...args) as Promise<never>

// The renderer sees exactly this object and nothing else from Node or Electron.
const api: AmberApi = {
  jobs: {
    list: () => invoke(IPC.jobsList),
    get: (id) => invoke(IPC.jobsGet, id),
    start: (goal, attachments, options) => invoke(IPC.jobsStart, goal, attachments, options ?? {}),
    approvePlan: (jobId, note) => invoke(IPC.jobsApprovePlan, jobId, note ?? ''),
    approvals: () => invoke(IPC.jobsApprovals),
    audit: (jobId) => invoke(IPC.jobsAudit, jobId ?? null),
    overview: () => invoke(IPC.jobsOverview),
    checkFile: (path) => invoke(IPC.jobsCheckFile, path),
    keysStatus: () => invoke(IPC.jobsKeysStatus),
    decide: (approvalId, approve, note) => invoke(IPC.jobsDecide, approvalId, approve, note ?? ''),
    answer: (jobId, answer) => invoke(IPC.jobsAnswer, jobId, answer),
    nextDay: () => invoke(IPC.jobsNextDay),
    today: () => invoke(IPC.jobsToday),
    specialists: () => invoke(IPC.jobsSpecialists),
    memory: () => invoke(IPC.jobsMemory),
    pickFile: () => invoke(IPC.jobsPickFile),
    remove: (jobId) => invoke(IPC.jobsDelete, jobId),
    exportJob: (jobId, format) => invoke(IPC.jobsExport, jobId, format),
    resetSample: () => invoke(IPC.jobsResetSample),
    openProject: () => invoke(IPC.jobsOpenProject),
    loadDemo: () => invoke(IPC.jobsLoadDemo),
  },
  live: {
    start: (speed) => invoke(IPC.liveStart, speed),
    stop: () => invoke(IPC.liveStop),
    restart: () => invoke(IPC.liveRestart),
    status: () => invoke(IPC.liveStatus),
    checkFile: (sample) => invoke(IPC.liveCheckFile, sample === true),
    saveFlagged: () => invoke(IPC.liveSaveFlagged),
  },
  app: {
    info: () => invoke(IPC.appInfo),
    openDataDir: () => invoke(IPC.appOpenDataDir),
    deleteAllData: () => invoke(IPC.appDeleteAllData),
    notifyTest: () => invoke(IPC.appNotifyTest),
    openExternal: (url) => invoke(IPC.appOpenExternal, url),
    activity: (limit) => invoke(IPC.appActivity, limit),
    printReady: () => invoke(IPC.printReady),
  },
  settings: {
    get: () => invoke(IPC.settingsGet),
    set: (patch) => invoke(IPC.settingsSet, patch),
  },
  system: {
    hardware: () => invoke(IPC.systemHardware),
    diagnostics: () => invoke(IPC.systemDiagnostics),
  },
  status: {
    get: () => invoke(IPC.statusGet),
    setPaused: (paused) => invoke(IPC.statusSetPaused, paused),
  },
  chat: {
    list: (query, filter) => invoke(IPC.chatList, query, filter ?? {}),
    get: (id) => invoke(IPC.chatGet, id),
    send: (request) => invoke(IPC.chatSend, request),
    stop: (id) => invoke(IPC.chatStop, id),
    regenerate: (id, options) => invoke(IPC.chatRegenerate, id, options ?? {}),
    edit: (id, messageId, text, options) => invoke(IPC.chatEdit, id, messageId, text, options ?? {}),
    showVersion: (id, messageId) => invoke(IPC.chatShowVersion, id, messageId),
    rewrite: (id, messageId, style) => invoke(IPC.chatRewrite, id, messageId, style),
    keepVersion: (id, keepId, discardId) => invoke(IPC.chatKeepVersion, id, keepId, discardId),
    image: (id) => invoke(IPC.chatImage, id),
    exportChat: (id) => invoke(IPC.chatExport, id),
    rename: (id, title) => invoke(IPC.chatRename, id, title),
    remove: (id) => invoke(IPC.chatRemove, id),
    discard: (id) => invoke(IPC.chatDiscard, id),
    pin: (id, pinned) => invoke(IPC.chatPin, id, pinned),
    archive: (ids, archived) => invoke(IPC.chatArchive, ids, archived),
    models: () => invoke(IPC.chatModels),
    moveToProject: (ids, projectId) => invoke(IPC.chatMove, ids, projectId),
    exportMany: (ids) => invoke(IPC.chatExportMany, ids),
    removeMany: (ids) => invoke(IPC.chatRemoveMany, ids),
    star: (id, starred) => invoke(IPC.chatStar, id, starred),
    starred: () => invoke(IPC.chatStarred),
    removeAll: () => invoke(IPC.chatRemoveAll),
    saveToObsidian: (id) => invoke(IPC.chatSaveToObsidian, id),
    presets: () => invoke(IPC.chatPresets),
  },
  models: {
    status: () => invoke(IPC.modelsStatus),
    start: () => invoke(IPC.modelsStart),
    stop: () => invoke(IPC.modelsStop),
    pull: (name) => invoke(IPC.modelsPull, name),
    cancelPull: (name) => invoke(IPC.modelsCancelPull, name),
    remove: (name) => invoke(IPC.modelsRemove, name),
    details: (name) => invoke(IPC.modelsDetails, name),
    catalog: () => invoke(IPC.modelsCatalog),
    benchmark: (name) => invoke(IPC.modelsBenchmark, name),
  },
  providers: {
    list: () => invoke(IPC.providersList),
    setKey: (id, key) => invoke(IPC.providersSetKey, id, key),
    test: (id) => invoke(IPC.providersTest, id),
    models: (id) => invoke(IPC.providersModels, id),
  },
  memory: {
    list: () => invoke(IPC.memoryList),
    add: (text, category) => invoke(IPC.memoryAdd, text, category),
    update: (id, patch) => invoke(IPC.memoryUpdate, id, patch),
    remove: (id) => invoke(IPC.memoryRemove, id),
    removeAll: () => invoke(IPC.memoryRemoveAll),
  },
  obsidian: {
    knownVaults: () => invoke(IPC.obsidianKnownVaults),
    chooseVault: () => invoke(IPC.obsidianChooseVault),
    setVault: (path) => invoke(IPC.obsidianSetVault, path),
    status: () => invoke(IPC.obsidianStatus),
    reindex: () => invoke(IPC.obsidianReindex),
    search: (query) => invoke(IPC.obsidianSearch, query),
    open: (path) => invoke(IPC.obsidianOpen, path),
    createNote: (title, body) => invoke(IPC.obsidianCreateNote, title, body),
    appendDaily: (text) => invoke(IPC.obsidianAppendDaily, text),
    clearIndex: () => invoke(IPC.obsidianClearIndex),
  },
  voice: {
    status: () => invoke(IPC.voiceStatus),
    install: () => invoke(IPC.voiceInstall),
    start: () => invoke(IPC.voiceStart),
    stop: () => invoke(IPC.voiceStop),
    audio: (samples) => ipcRenderer.send(IPC.voiceAudio, samples),
    setMuted: (muted) => ipcRenderer.send(IPC.voiceMuted, muted),
  },
  hermes: {
    status: () => invoke(IPC.hermesStatus),
    start: () => invoke(IPC.hermesStart),
    stop: () => invoke(IPC.hermesStop),
    emergencyStop: () => invoke(IPC.hermesEmergencyStop),
    memory: () => invoke(IPC.hermesMemory),
    clearMemory: () => invoke(IPC.hermesClearMemory),
    run: (command) => invoke(IPC.hermesRun, command),
  },
  files: {
    addGrant: (path) => invoke(IPC.filesAddGrant, path),
    removeGrant: (path) => invoke(IPC.filesRemoveGrant, path),
    list: (folder) => invoke(IPC.filesList, folder),
    read: (path) => invoke(IPC.filesRead, path),
    summarise: (path) => invoke(IPC.filesSummarise, path),
    pick: () => invoke(IPC.filesPick),
    extract: (path) => invoke(IPC.filesExtract, path),
    pathOf: (file) => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        return ''
      }
    },
  },
  documents: {
    extractPdf: (path) => invoke(IPC.documentsExtractPdf, path),
  },
  projects: {
    list: () => invoke(IPC.projectsList),
    create: (name) => invoke(IPC.projectsCreate, name),
    update: (id, patch) => invoke(IPC.projectsUpdate, id, patch),
    remove: (id) => invoke(IPC.projectsRemove, id),
    addDocument: (id, doc) => invoke(IPC.projectsAddDocument, id, doc),
    removeDocument: (id, docId) => invoke(IPC.projectsRemoveDocument, id, docId),
    conversations: (id) => invoke(IPC.projectsConversations, id),
  },
  quick: {
    hide: () => ipcRenderer.send(IPC.quickHide),
    openInMain: (id) => ipcRenderer.send(IPC.quickOpenInMain, id),
  },
  setup: {
    installOllama: () => invoke(IPC.setupInstallOllama),
    cancelInstall: () => invoke(IPC.setupCancelInstall),
  },
  web: {
    hasKey: () => invoke(IPC.webHasKey),
    setKey: (key) => invoke(IPC.webSetKey, key),
  },
  automation: {
    draft: (task) => invoke(IPC.automationDraft, task),
    run: (step) => invoke(IPC.automationRun, step),
    stop: () => invoke(IPC.automationStop),
    check: (step) => invoke(IPC.automationCheck, step),
  },
  agents: {
    codingAgents: () => invoke(IPC.agentsCoding),
    handOff: (id, folder, prompt) => invoke(IPC.agentsHandOff, id, folder, prompt),
  },
  tags: {
    list: () => invoke(IPC.tagsList),
    apply: (ids, name) => invoke(IPC.tagsApply, ids, name),
    unapply: (ids, tagId) => invoke(IPC.tagsUnapply, ids, tagId),
    rename: (tagId, name) => invoke(IPC.tagsRename, tagId, name),
    remove: (tagId) => invoke(IPC.tagsRemove, tagId),
  },
  prompts: {
    list: () => invoke(IPC.promptsList),
    add: (title, text) => invoke(IPC.promptsAdd, title, text),
    update: (id, patch) => invoke(IPC.promptsUpdate, id, patch),
    remove: (id) => invoke(IPC.promptsRemove, id),
  },
  events: {
    on: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: AmberEvent): void => listener(payload)
      ipcRenderer.on(IPC.event, handler)
      return () => ipcRenderer.removeListener(IPC.event, handler)
    },
  },
}

contextBridge.exposeInMainWorld('amber', api)
