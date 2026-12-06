import type { CloudModel, CloudProviderId, CostClass, ProviderId, StatusInfo } from '@shared/types'
import { emit } from '../events'
import { services } from '../services'
import { logActivity } from '../storage/db'
import { hasSecret } from '../storage/secrets'
import { getSettings } from '../storage/settings'
import { CLOUD, cloudProvider } from './cloud'
import { costAllowed, costClass, pickedModelRefusal } from './costPolicy'
import { ollamaExecutable, ollamaProvider, ollamaVersion } from './ollama'
import { flagFromError, readProviderState } from './providerState'
import { DEFAULT_FALLBACK_MODEL, DEFAULT_MODEL } from './toolChat'

/**
 * Amber: when no online service is set up in Settings, Chat uses a saved Gemini or Groq key (the
 * same keys and models Command Center uses; both have free tiers) instead of the local model.
 */
async function savedKeyRoute(): Promise<RoutePlan | null> {
  const candidates: [CloudProviderId, string][] = [
    ['gemini', DEFAULT_MODEL],
    ['groq', DEFAULT_FALLBACK_MODEL],
  ]
  for (const [id, model] of candidates) {
    if (readProviderState(id).flag !== 'ok') continue
    if (await hasSecret(`provider:${id}`)) return { provider: id, model, cost: 'free-confirmed', reason: null, blocked: false }
  }
  return null
}
import { ProviderError, type ChatResult, type ChatTurn, type OnToken } from './types'

let paused = false
let fallbackReason: string | null = null
const openRouterFree = new Set<string>()

export function rememberOpenRouterModels(models: CloudModel[]): void {
  for (const m of models) if (m.free) openRouterFree.add(m.id)
}

export function isPaused(): boolean {
  return paused
}

export function setPaused(value: boolean): void {
  paused = value
  logActivity('pause', value ? 'Amber paused' : 'Amber resumed')
  void pushStatus()
}

export interface RoutePlan {
  provider: ProviderId
  model: string
  cost: CostClass
  /** Why the cloud was not chosen (hybrid) or why the request cannot run (cloud mode). */
  reason: string | null
  /** Cloud mode with no eligible provider: the request must stop. */
  blocked: boolean
}

/** Decides where the next request goes, without sending anything. */
export async function planRoute(): Promise<RoutePlan> {
  const s = getSettings()
  const local: RoutePlan = { provider: 'ollama', model: s.ai.localModel, cost: 'local-free', reason: null, blocked: false }
  if (s.ai.mode === 'local') return local

  const id = s.ai.cloudProvider
  let reason: string | null = null
  let cost: CostClass = 'unknown'
  if (!id) {
    reason = 'no online service is chosen in Settings › AI models'
  } else {
    const p = s.providers[id]
    const name = CLOUD[id].name
    cost = costClass(id, p.model, s, openRouterFree)
    const state = readProviderState(id)
    if (!p.enabled) reason = `${name} is switched off`
    else if (!(await hasSecret(`provider:${id}`))) reason = `there is no API key for ${name}`
    else if (!costAllowed(cost, s.ai.zeroCost)) reason = `${name} ${p.model} ${cost === 'paid' ? 'could charge you' : 'is not confirmed as free'}, and Free AI only is on`
    else if (state.flag !== 'ok') reason = state.detail ?? `${name} is unavailable`
  }

  if (reason || !id) {
    const saved = await savedKeyRoute()
    if (saved) return saved
  }

  if (s.ai.mode === 'cloud') {
    if (reason || !id) return { provider: id ?? 'ollama', model: id ? s.providers[id].model : '', cost, reason, blocked: true }
    return { provider: id, model: s.providers[id].model, cost, reason: null, blocked: false }
  }
  // Hybrid: cloud when eligible, otherwise the local model.
  if (reason || !id) return { ...local, reason: id ? reason : null }
  return { provider: id, model: s.providers[id].model, cost, reason: null, blocked: false }
}

/**
 * For requests that carry your files: they only go to a cloud model if you allowed it. In
 * hybrid mode the local model answers instead; in cloud mode the request stops and says why.
 */
export async function planRouteForPrivate(): Promise<RoutePlan> {
  const plan = await planRoute()
  const s = getSettings()
  if (plan.provider === 'ollama' || plan.blocked || s.ai.allowCloudForPrivate) return plan
  if (s.ai.mode === 'cloud') {
    return { ...plan, blocked: true, reason: 'files, pictures and notes stay on this computer unless you allow sharing them in Settings › AI models' }
  }
  return { provider: 'ollama', model: s.ai.localModel, cost: 'local-free', reason: null, blocked: false }
}

/**
 * Plans a request for a model you picked (Compare two models), with the same checks as every
 * other answer. When a check fails the plan is blocked and says why; it never switches model.
 */
export async function planForModel(provider: ProviderId, model: string, privateContent: boolean): Promise<RoutePlan> {
  if (provider === 'ollama') return { provider, model, cost: 'local-free', reason: null, blocked: false }
  const s = getSettings()
  const state = readProviderState(provider)
  const reason = pickedModelRefusal({
    provider,
    name: CLOUD[provider].name,
    model,
    settings: s,
    hasKey: await hasSecret(`provider:${provider}`),
    unavailable: state.flag === 'ok' ? null : (state.detail ?? `${CLOUD[provider].name} is unavailable`),
    privateContent,
    openRouterFree,
  })
  return { provider, model, cost: costClass(provider, model, s, openRouterFree), reason, blocked: reason !== null }
}

export interface RoutedResult extends ChatResult {
  provider: ProviderId
  model: string
}

const FALLBACK_KINDS = new Set(['network', 'quota', 'paid', 'auth'])

/**
 * Runs a chat request where planRoute says. In hybrid mode a cloud failure before the first
 * token switches to the local model; in cloud mode it stops and explains. Never to a paid provider.
 */
export async function routeChat(
  plan: RoutePlan,
  messages: ChatTurn[],
  onToken: OnToken,
  signal: AbortSignal,
  /** fallback: false keeps a cloud failure from being answered by the local model instead (Compare). */
  options: { format?: Record<string, unknown>; fallback?: boolean } = {},
): Promise<RoutedResult> {
  const { format, fallback = true } = options
  if (paused) throw new ProviderError('Amber is paused. Resume it from the top bar or the tray.', 'blocked')
  const s = getSettings()
  if (plan.blocked) {
    logActivity('blocked', plan.reason ?? 'Online AI is set to Always but no service can answer')
    throw new ProviderError(`Online AI is set to Always, but it can't answer: ${plan.reason ?? 'no service is available'}.`, 'blocked')
  }
  if (plan.provider === 'ollama') {
    fallbackReason = s.ai.mode === 'hybrid' ? plan.reason : null
    const result = await ollamaProvider.chat({ model: plan.model, messages, numCtx: s.ai.numCtx, format }, onToken, signal)
    void pushStatus()
    return { ...result, provider: 'ollama', model: plan.model }
  }

  const id = plan.provider as CloudProviderId
  let streamed = false
  try {
    const result = await cloudProvider(id).chat(
      { model: plan.model, messages },
      (token, kind) => {
        streamed = true
        onToken(token, kind)
      },
      signal,
    )
    fallbackReason = null
    void pushStatus()
    return { ...result, provider: id, model: plan.model }
  } catch (error) {
    if (!(error instanceof ProviderError) || error.kind === 'aborted') throw error
    flagFromError(id, error)
    logActivity('provider-error', `${CLOUD[id].name}: ${error.message}`)
    if (s.ai.mode !== 'hybrid' || !fallback || streamed || !FALLBACK_KINDS.has(error.kind)) {
      void pushStatus()
      throw error
    }
    fallbackReason = `${CLOUD[id].name} is unavailable (${error.message}).`
    void pushStatus()
    const result = await ollamaProvider.chat({ model: s.ai.localModel, messages, numCtx: s.ai.numCtx, format }, onToken, signal)
    return { ...result, provider: 'ollama', model: s.ai.localModel }
  }
}

export async function currentStatus(): Promise<StatusInfo> {
  const s = getSettings()
  const plan = await planRoute()
  const version = await ollamaVersion()
  return {
    paused,
    mode: s.ai.mode,
    provider: plan.provider,
    model: plan.model,
    cost: plan.blocked ? 'unknown' : plan.cost,
    fallbackReason: s.ai.mode === 'hybrid' ? (fallbackReason ?? plan.reason) : plan.blocked ? plan.reason : null,
    ollama: version ? 'running' : ollamaExecutable() ? 'stopped' : 'not-installed',
    voice: services().voice,
    hermes: services().hermes,
  }
}

export async function pushStatus(): Promise<void> {
  try {
    emit({ type: 'status', status: await currentStatus() })
  } catch {
    // The status strip is informational; never let it break a request.
  }
}
