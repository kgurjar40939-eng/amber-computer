import type { CloudProviderId, CostClass, ProviderId, Settings } from '@shared/types'

/**
 * Gemini models Google lists as "free of charge" on the free tier. A data list, shown on the
 * Providers screen and refreshed with releases. Anything not on it counts as unknown (= paid).
 */
export const GEMINI_FREE_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']

export const COST_NOTES: Record<CloudProviderId, string> = {
  openrouter: 'Free for models marked "free", up to about 50 messages a day.',
  gemini: 'Free while your Google AI Studio account has no payment method, for the Flash models.',
  groq: 'Free plan unless you upgrade on groq.com.',
  deepseek: 'Charges per message. Only usable with Free AI only switched off.',
  openai: 'Charges per message. Only usable with Free AI only switched off.',
  anthropic: 'Charges per message (a Claude subscription does not include API use). Only usable with Free AI only switched off.',
}

/**
 * The one place that decides what a request may cost. `openRouterFree` is the set of model ids
 * OpenRouter reported with a prompt and completion price of 0.
 */
export function costClass(
  provider: ProviderId,
  model: string,
  settings: Settings,
  openRouterFree: ReadonlySet<string> = new Set(),
): CostClass {
  switch (provider) {
    case 'ollama':
      return 'local-free'
    case 'openrouter':
      return model.endsWith(':free') || openRouterFree.has(model) ? 'free-confirmed' : 'paid'
    case 'gemini':
      return settings.providers.gemini.freeConfirmed && GEMINI_FREE_MODELS.includes(model) ? 'free-confirmed' : 'unknown'
    case 'groq':
      return settings.providers.groq.freeConfirmed ? 'free-confirmed' : 'unknown'
    case 'deepseek':
    case 'anthropic':
      return 'paid'
    case 'openai':
      return 'unknown'
  }
}

/** With ZERO-COST on, only local and confirmed-free requests pass. Unknown counts as paid. */
export function costAllowed(cost: CostClass, zeroCost: boolean): boolean {
  if (!zeroCost) return true
  return cost === 'local-free' || cost === 'free-confirmed'
}

/**
 * Why a model you picked yourself (Compare two models) may not answer, or null when it may. The
 * same rules as everyday answers: a service must be switched on, have a key, cost nothing while
 * Free AI only is on, and be available; and your files and pictures only go online if you allowed it.
 */
export function pickedModelRefusal(input: {
  provider: ProviderId
  /** The service's name as shown to you. */
  name: string
  model: string
  settings: Settings
  hasKey: boolean
  /** Set when the service is flagged (quota used up, payment required…). */
  unavailable: string | null
  privateContent: boolean
  openRouterFree?: ReadonlySet<string>
}): string | null {
  const { provider, name, model, settings } = input
  if (provider === 'ollama') return null
  const cost = costClass(provider, model, settings, input.openRouterFree)
  if (!settings.providers[provider].enabled) return `${name} is switched off`
  if (!input.hasKey) return `there is no API key for ${name}`
  if (!costAllowed(cost, settings.ai.zeroCost)) return `${name} ${model} ${cost === 'paid' ? 'could charge you' : 'is not confirmed as free'}, and Free AI only is on`
  if (input.unavailable) return input.unavailable
  if (input.privateContent && !settings.ai.allowCloudForPrivate) return 'files, pictures and notes stay on this computer unless you allow sharing them in Settings › AI models'
  return null
}
