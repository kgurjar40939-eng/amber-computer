import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { CatalogEntry, InstalledModel, ModelDetails, OllamaStatus } from '@shared/types'
import { getSettings } from '../storage/settings'
import { ndjson } from './stream'
import { hasImages, httpError, ProviderError, toProviderError, type ChatProvider, type ChatRequest, type ChatResult, type OnToken } from './types'

// Every control here maps to a documented Ollama REST endpoint on localhost.

const baseUrl = (): string => getSettings().ai.ollamaUrl

async function call(path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(timeoutMs)
  let response: Response
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      ...init,
      signal,
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    })
  } catch (error) {
    throw toProviderError('Ollama', error)
  }
  if (!response.ok) throw await httpError('Ollama', response)
  return response
}

export async function ollamaVersion(): Promise<string | null> {
  try {
    const response = await fetch(`${baseUrl()}/api/version`, { signal: AbortSignal.timeout(1500) })
    if (!response.ok) return null
    const json = (await response.json()) as { version?: string }
    return json.version ?? null
  } catch {
    return null
  }
}

interface TagsResponse {
  models?: {
    name: string
    size: number
    modified_at?: string
    details?: { family?: string; parameter_size?: string; quantization_level?: string }
  }[]
}

export async function installedModels(): Promise<InstalledModel[]> {
  const [tags, ps] = await Promise.all([
    call('/api/tags').then((r) => r.json() as Promise<TagsResponse>),
    call('/api/ps')
      .then((r) => r.json() as Promise<{ models?: { name: string }[] }>)
      .catch(() => ({ models: [] })),
  ])
  const running = new Set((ps.models ?? []).map((m) => m.name))
  return (tags.models ?? []).map((m) => ({
    name: m.name,
    sizeBytes: m.size,
    family: m.details?.family ?? null,
    parameters: m.details?.parameter_size ?? null,
    quantization: m.details?.quantization_level ?? null,
    modifiedAt: m.modified_at ?? null,
    running: running.has(m.name),
  }))
}

export async function modelDetails(name: string): Promise<ModelDetails> {
  const json = (await call('/api/show', { method: 'POST', body: JSON.stringify({ model: name }) }).then((r) => r.json())) as {
    details?: { family?: string; parameter_size?: string; quantization_level?: string }
    model_info?: Record<string, unknown>
    capabilities?: string[]
    license?: string
  }
  const info = json.model_info ?? {}
  const contextKey = Object.keys(info).find((k) => k.endsWith('.context_length'))
  return {
    name,
    family: json.details?.family ?? null,
    parameters: json.details?.parameter_size ?? null,
    quantization: json.details?.quantization_level ?? null,
    contextLength: contextKey ? Number(info[contextKey]) : null,
    capabilities: json.capabilities ?? [],
    license: json.license ? json.license.split('\n')[0].slice(0, 120) : null,
  }
}

export interface PullProgress {
  status: string
  completed: number | null
  total: number | null
}

export async function pullModel(name: string, onProgress: (p: PullProgress) => void, signal: AbortSignal): Promise<void> {
  const response = await call('/api/pull', { method: 'POST', body: JSON.stringify({ model: name, stream: true }), signal })
  if (!response.body) throw new ProviderError('Ollama sent no download progress', 'other')
  for await (const event of ndjson<{ status?: string; completed?: number; total?: number; error?: string }>(response.body)) {
    if (event.error) throw new ProviderError(event.error, 'other')
    onProgress({ status: event.status ?? '', completed: event.completed ?? null, total: event.total ?? null })
  }
}

export async function deleteModel(name: string): Promise<void> {
  await call('/api/delete', { method: 'DELETE', body: JSON.stringify({ model: name }) })
}

/** What each installed model can do (from /api/show), cached per model. Null if Ollama didn't say. */
const capabilityCache = new Map<string, string[]>()
async function capabilitiesOf(model: string): Promise<string[] | null> {
  const known = capabilityCache.get(model)
  if (known) return known
  try {
    const { capabilities } = await modelDetails(model)
    capabilityCache.set(model, capabilities)
    return capabilities
  } catch {
    return null
  }
}

/** Which installed models can think before answering. */
async function canThink(model: string): Promise<boolean> {
  return (await capabilitiesOf(model))?.includes('thinking') ?? false
}

/** Pictures only go to models that understand images; others get a clear reason instead. */
async function checkVision(model: string): Promise<void> {
  const capabilities = await capabilitiesOf(model)
  if (capabilities && capabilities.length > 0 && !capabilities.includes('vision')) {
    throw new ProviderError(
      `${model} can't see pictures. Download a model that understands images on the Models page (for example gemma3:4b), then choose it in the message box.`,
      'other',
    )
  }
}

interface ChatChunk {
  message?: { content?: string; thinking?: string }
  done?: boolean
  error?: string
  eval_count?: number
  eval_duration?: number
}

export const ollamaProvider: ChatProvider = {
  id: 'ollama',
  async chat(request: ChatRequest, onToken: OnToken, signal: AbortSignal): Promise<ChatResult> {
    let response: Response
    // Thinking models get an explicit choice: reason first (shown apart) or answer straight away.
    // Other models must not be sent `think` at all, or Ollama refuses the request.
    const think = !request.format && (await canThink(request.model)) ? getSettings().ai.thinking === 'on' : undefined
    if (hasImages(request.messages)) await checkVision(request.model)
    // Ollama takes pictures as a list of base64 strings on the message.
    const messages = request.messages.map(({ role, content, images }) => (images?.length ? { role, content, images: images.map((i) => i.data) } : { role, content }))
    try {
      response = await fetch(`${baseUrl()}/api/chat`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: request.model,
          messages,
          stream: true,
          options: { num_ctx: request.numCtx ?? getSettings().ai.numCtx },
          ...(request.format ? { format: request.format } : {}),
          ...(think !== undefined ? { think } : {}),
        }),
      })
    } catch (error) {
      const e = toProviderError('Ollama', error)
      if (e.kind === 'network') throw new ProviderError('Ollama is not running. Start it on the Models screen.', 'network')
      throw e
    }
    if (!response.ok) {
      const e = await httpError('Ollama', response)
      if (response.status === 404) {
        throw new ProviderError(`The model "${request.model}" is not installed. Download it on the Models screen.`, 'other', 404)
      }
      throw e
    }
    if (!response.body) throw new ProviderError('Ollama sent an empty reply', 'other')
    let content = ''
    let tokensPerSecond: number | null = null
    try {
      for await (const chunk of ndjson<ChatChunk>(response.body)) {
        if (chunk.error) throw new ProviderError(chunk.error, 'other')
        if (chunk.message?.thinking) onToken(chunk.message.thinking, 'reasoning')
        const token = chunk.message?.content ?? ''
        if (token) {
          content += token
          onToken(token)
        }
        if (chunk.done && chunk.eval_count && chunk.eval_duration) {
          tokensPerSecond = chunk.eval_count / (chunk.eval_duration / 1e9)
        }
      }
    } catch (error) {
      throw toProviderError('Ollama', error)
    }
    return { content, tokensPerSecond }
  },
}

// ---------------------------------------------------------------- the ollama.exe process

let child: ChildProcess | null = null

export function ollamaExecutable(): string | null {
  const candidates = [
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe'),
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Ollama', 'ollama.exe'),
  ]
  return candidates.find((p) => existsSync(p)) ?? null
}

export async function ollamaStatus(): Promise<OllamaStatus> {
  const version = await ollamaVersion()
  const running = version !== null
  let models: InstalledModel[] = []
  if (running) {
    try {
      models = await installedModels()
    } catch {
      models = []
    }
  }
  return {
    installed: running || ollamaExecutable() !== null,
    running,
    version,
    startedByAmber: child !== null && child.exitCode === null,
    models,
  }
}

/** Runs `ollama serve` as Amber's child process and waits until it answers. */
export async function startOllama(): Promise<OllamaStatus> {
  if (await ollamaVersion()) return ollamaStatus()
  const exe = ollamaExecutable()
  if (!exe) throw new Error('Ollama is not installed. Install it from ollama.com, then press Start again.')
  const url = new URL(baseUrl())
  child = spawn(exe, ['serve'], {
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, OLLAMA_HOST: url.host },
  })
  child.once('exit', () => {
    child = null
  })
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (await ollamaVersion()) return ollamaStatus()
  }
  throw new Error('Ollama was started but did not answer within 10 seconds')
}

/** Stops Ollama only if Amber started it; a service you started yourself is left alone. */
export async function stopOllama(): Promise<OllamaStatus> {
  if (child && child.exitCode === null) {
    child.kill()
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  child = null
  return ollamaStatus()
}

export function stopOllamaOnExit(): void {
  if (child && child.exitCode === null) child.kill()
}

// ---------------------------------------------------------------- the curated catalog

const GB = 1024 ** 3

/** Verified names and download sizes from ollama.com (see docs/architecture.md §5). */
const CATALOG: Omit<CatalogEntry, 'fit'>[] = [
  { name: 'qwen2.5:3b', downloadBytes: 1.9 * GB, context: '32K', capabilities: ['tools'], note: 'Good default for this laptop' },
  { name: 'llama3.2:3b', downloadBytes: 2.0 * GB, context: '128K', capabilities: ['tools'], note: 'Good all-rounder' },
  { name: 'qwen3:4b', downloadBytes: 2.5 * GB, context: '256K', capabilities: ['tools', 'thinking'], note: 'Thinking mode is slower' },
  { name: 'phi4-mini', downloadBytes: 2.5 * GB, context: '128K', capabilities: ['tools'], note: 'Good at reasoning for its size' },
  { name: 'gemma3:4b', downloadBytes: 3.4 * GB, context: '128K', capabilities: ['vision'], note: 'Understands images' },
  { name: 'qwen2.5-coder:3b', downloadBytes: 1.9 * GB, context: '32K', capabilities: ['tools'], note: 'Coding help' },
  { name: 'qwen2.5-coder:7b', downloadBytes: 4.7 * GB, context: '32K', capabilities: ['tools'], note: 'Better coding help, slower' },
  { name: 'deepseek-r1:7b', downloadBytes: 4.7 * GB, context: '128K', capabilities: ['tools', 'thinking'], note: 'Usable but slow on this CPU' },
  { name: 'gpt-oss:20b', downloadBytes: 13 * GB, context: '128K', capabilities: ['tools', 'thinking'], note: 'Mixture-of-experts; measure before relying on it' },
  { name: 'nomic-embed-text', downloadBytes: 0.274 * GB, context: '2K', capabilities: ['embedding'], note: 'For semantic search over notes' },
]

/** ≤4B is "good", 7–8B "slower", anything over ~12 GB is not recommended on a CPU-only laptop. */
export function catalog(ramTotalBytes: number): CatalogEntry[] {
  return CATALOG.map((entry) => {
    let fit: CatalogEntry['fit'] = 'good'
    if (entry.downloadBytes > 12 * GB || entry.downloadBytes * 1.3 > ramTotalBytes * 0.6) fit = 'not-recommended'
    else if (entry.downloadBytes > 3.5 * GB) fit = 'slower'
    return { ...entry, fit }
  })
}
