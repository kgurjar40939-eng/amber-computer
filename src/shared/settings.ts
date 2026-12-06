import type {
  AiMode,
  CloudProviderId,
  ProviderSettings,
  QuickHotkey,
  Settings,
  SettingsPatch,
  VoiceLanguage,
  WebProvider,
  WindowState,
} from './types'

export const CLOUD_PROVIDER_IDS: CloudProviderId[] = ['openrouter', 'gemini', 'groq', 'deepseek', 'openai', 'anthropic']

const DEFAULT_PROVIDER_MODELS: Record<CloudProviderId, string> = {
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  gemini: 'gemini-2.5-flash',
  groq: 'llama-3.3-70b-versatile',
  deepseek: 'deepseek-chat',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
}

export const DEFAULT_SETTINGS: Settings = {
  closeToTray: true,
  theme: 'light',
  launchAtLogin: false,
  notifications: true,
  sidebarCollapsed: false,
  window: { width: 1200, height: 780, maximized: false },
  ai: {
    mode: 'hybrid',
    zeroCost: true,
    ollamaUrl: 'http://127.0.0.1:11434',
    localModel: 'qwen2.5:3b',
    numCtx: 8192,
    cloudProvider: null,
    allowCloudForPrivate: false,
    preset: 'general',
    thinking: 'on',
  },
  providers: Object.fromEntries(
    CLOUD_PROVIDER_IDS.map((id) => [id, { enabled: false, freeConfirmed: false, model: DEFAULT_PROVIDER_MODELS[id] }]),
  ) as Record<CloudProviderId, ProviderSettings>,
  memory: { enabled: true },
  obsidian: { vaultPath: null, exclusions: [], readOnly: false, useInChat: true },
  voice: {
    language: 'auto',
    ttsVoice: '',
    rate: 1,
    volume: 1,
    speakReplies: true,
    interruptBySpeaking: false,
  },
  hermes: { isolatedHome: true, port: 8642 },
  files: { grants: [] },
  automation: { enabled: false },
  profile: { instructions: '' },
  quick: { hotkey: 'Ctrl+Alt+Space' },
  web: { provider: 'duckduckgo' },
  // The first-run wizard sets up local models; Amber uses online models, so it starts skipped.
  onboarded: true,
}

export const QUICK_HOTKEYS: QuickHotkey[] = ['Ctrl+Alt+Space', 'Alt+Space', 'Ctrl+Shift+Space', 'off']

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const str = (value: unknown, fallback: string, max = 500): string =>
  typeof value === 'string' && value.length <= max ? value : fallback

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback

const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = finite(value)
  return n === undefined ? fallback : Math.min(max, Math.max(min, n))
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

function normalizeWindow(value: unknown): WindowState {
  const fallback = DEFAULT_SETTINGS.window
  if (typeof value !== 'object' || value === null) return { ...fallback }
  const raw = value as Record<string, unknown>
  const width = finite(raw.width)
  const height = finite(raw.height)
  const state: WindowState = {
    width: width !== undefined && width >= 640 ? Math.round(width) : fallback.width,
    height: height !== undefined && height >= 480 ? Math.round(height) : fallback.height,
    maximized: bool(raw.maximized, fallback.maximized),
  }
  const x = finite(raw.x)
  const y = finite(raw.y)
  if (x !== undefined && y !== undefined) {
    state.x = Math.round(x)
    state.y = Math.round(y)
  }
  return state
}

function normalizeOllamaUrl(value: unknown): string {
  const fallback = DEFAULT_SETTINGS.ai.ollamaUrl
  if (typeof value !== 'string') return fallback
  try {
    const url = new URL(value)
    // Ollama is a local service; Amber never sends local-model traffic anywhere else.
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    return local && url.protocol === 'http:' ? url.origin : fallback
  } catch {
    return fallback
  }
}

/**
 * Turns whatever is on disk (or whatever the renderer sends) into a valid Settings
 * object. Unknown keys are dropped and bad values fall back to the defaults, so a
 * damaged settings.json can never crash the app.
 */
export function normalizeSettings(input: unknown): Settings {
  const raw = record(input)
  const d = DEFAULT_SETTINGS
  const ai = record(raw.ai)
  const providers = record(raw.providers)
  const memory = record(raw.memory)
  const obsidian = record(raw.obsidian)
  const voice = record(raw.voice)
  const hermes = record(raw.hermes)
  const files = record(raw.files)
  const automation = record(raw.automation)
  const profile = record(raw.profile)
  const quick = record(raw.quick)
  const web = record(raw.web)
  const cloud = ai.cloudProvider
  return {
    closeToTray: bool(raw.closeToTray, d.closeToTray),
    theme: raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : d.theme,
    launchAtLogin: bool(raw.launchAtLogin, d.launchAtLogin),
    notifications: bool(raw.notifications, d.notifications),
    sidebarCollapsed: bool(raw.sidebarCollapsed, d.sidebarCollapsed),
    window: normalizeWindow(raw.window),
    ai: {
      mode: oneOf<AiMode>(ai.mode, ['local', 'cloud', 'hybrid'], d.ai.mode),
      zeroCost: bool(ai.zeroCost, d.ai.zeroCost),
      ollamaUrl: normalizeOllamaUrl(ai.ollamaUrl),
      localModel: str(ai.localModel, d.ai.localModel, 200),
      numCtx: Math.round(clamp(ai.numCtx, 2048, 131072, d.ai.numCtx)),
      cloudProvider:
        typeof cloud === 'string' && (CLOUD_PROVIDER_IDS as string[]).includes(cloud) ? (cloud as CloudProviderId) : null,
      allowCloudForPrivate: bool(ai.allowCloudForPrivate, d.ai.allowCloudForPrivate),
      preset: str(ai.preset, d.ai.preset, 50),
      thinking: oneOf<'on' | 'off'>(ai.thinking, ['on', 'off'], d.ai.thinking),
    },
    providers: Object.fromEntries(
      CLOUD_PROVIDER_IDS.map((id) => {
        const p = record(providers[id])
        const fallback = d.providers[id]
        return [
          id,
          {
            enabled: bool(p.enabled, fallback.enabled),
            freeConfirmed: bool(p.freeConfirmed, fallback.freeConfirmed),
            model: str(p.model, fallback.model, 200) || fallback.model,
          },
        ]
      }),
    ) as Record<CloudProviderId, ProviderSettings>,
    memory: { enabled: bool(memory.enabled, d.memory.enabled) },
    obsidian: {
      vaultPath: typeof obsidian.vaultPath === 'string' && obsidian.vaultPath.length < 1000 ? obsidian.vaultPath : null,
      exclusions: Array.isArray(obsidian.exclusions)
        ? obsidian.exclusions.filter((e): e is string => typeof e === 'string' && e.length < 300).slice(0, 100)
        : [],
      readOnly: bool(obsidian.readOnly, d.obsidian.readOnly),
      useInChat: bool(obsidian.useInChat, d.obsidian.useInChat),
    },
    voice: {
      language: oneOf<VoiceLanguage>(voice.language, ['auto', 'en', 'hi'], d.voice.language),
      ttsVoice: str(voice.ttsVoice, d.voice.ttsVoice, 300),
      rate: clamp(voice.rate, 0.5, 2, d.voice.rate),
      volume: clamp(voice.volume, 0, 1, d.voice.volume),
      speakReplies: bool(voice.speakReplies, d.voice.speakReplies),
      interruptBySpeaking: bool(voice.interruptBySpeaking, d.voice.interruptBySpeaking),
    },
    hermes: {
      isolatedHome: bool(hermes.isolatedHome, d.hermes.isolatedHome),
      port: Math.round(clamp(hermes.port, 1024, 65535, d.hermes.port)),
    },
    files: {
      // Grants are only ever added through the main process, which checks each folder; this
      // just keeps the list well-formed.
      grants: Array.isArray(files.grants)
        ? [...new Set(files.grants.filter((g): g is string => typeof g === 'string' && g.length > 2 && g.length < 1000))].slice(0, 50)
        : [],
    },
    automation: { enabled: bool(automation.enabled, d.automation.enabled) },
    profile: { instructions: typeof profile.instructions === 'string' ? profile.instructions.slice(0, 3000) : d.profile.instructions },
    quick: { hotkey: oneOf<QuickHotkey>(quick.hotkey, QUICK_HOTKEYS, d.quick.hotkey) },
    web: { provider: oneOf<WebProvider>(web.provider, ['duckduckgo', 'tavily'], d.web.provider) },
    onboarded: bool(raw.onboarded, d.onboarded),
  }
}

/** Applies a patch: top-level values replace, nested groups merge one level deep. */
export function mergeSettings(current: Settings, patch: SettingsPatch | Record<string, unknown>): Settings {
  const raw = record(patch)
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in current)) continue
    const existing = (current as unknown as Record<string, unknown>)[key]
    if (key === 'providers') {
      const merged: Record<string, unknown> = { ...current.providers }
      for (const [id, p] of Object.entries(record(value))) {
        if (id in merged) merged[id] = { ...record(merged[id]), ...record(p) }
      }
      next.providers = merged
    } else if (typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
      next[key] = { ...record(existing), ...record(value) }
    } else {
      next[key] = value
    }
  }
  return normalizeSettings(next)
}
