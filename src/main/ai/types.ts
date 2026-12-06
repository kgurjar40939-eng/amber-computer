import type { ProviderId } from '@shared/types'

/** A picture sent with a user turn: base64 without the data: prefix. */
export interface ChatImage {
  mime: string
  data: string
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant'
  content: string
  /** Pictures that go with this turn (only models that understand images can read them). */
  images?: ChatImage[]
}

export const hasImages = (turns: ChatTurn[]): boolean => turns.some((t) => (t.images?.length ?? 0) > 0)

export interface ChatRequest {
  model: string
  messages: ChatTurn[]
  numCtx?: number
  /** A JSON schema the reply must follow (Ollama structured outputs). Cloud providers ignore it. */
  format?: Record<string, unknown>
}

export interface ChatResult {
  content: string
  /** Measured generation speed when the provider reports it (Ollama does). */
  tokensPerSecond: number | null
}

/** `kind` is 'reasoning' for a thinking model's reasoning, which is shown apart from the answer. */
export type OnToken = (token: string, kind?: 'reasoning') => void

export interface ChatProvider {
  id: ProviderId
  chat(request: ChatRequest, onToken: OnToken, signal: AbortSignal): Promise<ChatResult>
}

/**
 * network: could not reach the service · auth: key rejected · quota: 429 / limit reached ·
 * paid: 402 or a paid model · blocked: ZERO-COST refused it · aborted: you pressed Stop.
 */
export type ProviderErrorKind = 'network' | 'auth' | 'quota' | 'paid' | 'blocked' | 'aborted' | 'other'

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind: ProviderErrorKind,
    readonly status: number | null = null,
    readonly resetAt: number | null = null,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

/** Turns a failed fetch or HTTP status into a ProviderError with a reason people can read. */
export async function httpError(provider: string, response: Response): Promise<ProviderError> {
  let detail = ''
  try {
    const text = await response.text()
    try {
      const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
      detail = typeof json.error === 'string' ? json.error : (json.error?.message ?? json.message ?? text)
    } catch {
      detail = text
    }
  } catch {
    detail = ''
  }
  detail = detail.slice(0, 300)
  const status = response.status
  const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10)
  const resetAt = Number.isFinite(retryAfter) ? Date.now() + retryAfter * 1000 : null
  const suffix = detail ? `: ${detail}` : ''
  if (status === 401 || status === 403) return new ProviderError(`${provider} rejected the key (${status})${suffix}`, 'auth', status)
  if (status === 402) return new ProviderError(`${provider} requires payment (402)${suffix}`, 'paid', status)
  if (status === 429) return new ProviderError(`${provider} quota or rate limit reached (429)${suffix}`, 'quota', status, resetAt)
  if (status >= 500) return new ProviderError(`${provider} is having problems (${status})${suffix}`, 'network', status)
  return new ProviderError(`${provider} returned ${status}${suffix}`, 'other', status)
}

export function toProviderError(provider: string, error: unknown): ProviderError {
  if (error instanceof ProviderError) return error
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return error.name === 'TimeoutError'
      ? new ProviderError(`${provider} did not answer in time`, 'network')
      : new ProviderError('Stopped', 'aborted')
  }
  const message = error instanceof Error ? error.message : String(error)
  return new ProviderError(`Could not reach ${provider} (${message})`, 'network')
}
