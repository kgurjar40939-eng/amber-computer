import { CLOUD } from './providers'
import { httpError, ProviderError, toProviderError, type ChatImage } from './types'

// Non-streaming chat with tool calling, for the agent. Gemini answers first; Groq is the fallback.
// No Electron imports: the desktop app, the MCP server and the tests all use this file.

/**
 * Default models, both listed by a free key in December 2026. gemini-3.5-flash-lite answered a
 * two-step tool exchange in about 1 s (gemini-3.5-flash took 6-50 s); gpt-oss-120b calls tools well.
 */
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite'
export const DEFAULT_FALLBACK_MODEL = 'openai/gpt-oss-120b'

/** A tool the model may call, in the OpenAI "function" format. */
export interface ToolSpec {
  name: string
  description: string
  /** JSON schema of the arguments. */
  parameters: Record<string, unknown>
}

/** A tool call exactly as the provider sent it (Gemini adds a thought signature we must send back). */
export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
  extra_content?: unknown
}

export type ToolMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string; images?: ChatImage[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolChatResult {
  message: { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  provider: 'gemini' | 'groq'
  model: string
  usage: { inputTokens: number; outputTokens: number }
  seconds: number
}

export interface ToolChatOptions {
  keys: { gemini?: string | null; groq?: string | null }
  /** Defaults to AMBER_MODEL, then DEFAULT_MODEL. */
  model?: string
  /** Defaults to AMBER_FALLBACK_MODEL, then DEFAULT_FALLBACK_MODEL. */
  fallbackModel?: string
  /** Called with one line per attempt, e.g. "gemini-3.5-flash: 429, retrying in 5 s". */
  log?: (line: string) => void
  /** How long to wait before the one retry after a 429 (tests set 0). */
  retryDelayMs?: number
  signal?: AbortSignal
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Gemini's free tier allows 15 requests a minute per model (measured December 2026). We pace our
 * own calls to stay under it instead of running into 429s. AMBER_GEMINI_RPM changes the limit.
 */
const geminiCalls: number[] = []
async function paceGemini(log: (line: string) => void): Promise<void> {
  const limit = Number(process.env.AMBER_GEMINI_RPM) || 14
  for (;;) {
    const now = Date.now()
    while (geminiCalls.length && now - geminiCalls[0]! > 60_000) geminiCalls.shift()
    if (geminiCalls.length < limit) break
    const wait = 60_000 - (now - geminiCalls[0]!) + 250
    log(`pacing: waiting ${Math.ceil(wait / 1000)} s to stay under Gemini's free limit of ${limit + 1} requests a minute`)
    await sleep(wait)
  }
  geminiCalls.push(Date.now())
}

/** The messages in the provider's format: pictures become image parts; Gemini needs thought signatures. */
function wireMessages(messages: ToolMessage[], provider: 'gemini' | 'groq'): unknown[] {
  return messages.map((m) => {
    if (m.role === 'user' && m.images?.length) {
      return {
        role: 'user',
        content: [{ type: 'text', text: m.content }, ...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))],
      }
    }
    if (m.role === 'user') return { role: 'user', content: m.content }
    if (m.role === 'assistant' && m.tool_calls?.length) {
      const calls = m.tool_calls.map((c) => {
        const plain = { id: c.id, type: 'function', function: c.function }
        if (provider === 'groq') return plain // Groq does not accept Gemini's extra fields
        // Gemini 3 wants each earlier call's thought signature back. Calls made by another model have
        // none; Google documents this placeholder for that case.
        return { ...plain, extra_content: c.extra_content ?? { google: { thought_signature: 'skip_thought_signature_validator' } } }
      })
      return { role: 'assistant', content: m.content ?? '', tool_calls: calls }
    }
    return m
  })
}

async function callOnce(
  provider: 'gemini' | 'groq',
  key: string,
  model: string,
  messages: ToolMessage[],
  tools: ToolSpec[],
  signal: AbortSignal | undefined,
): Promise<ToolChatResult> {
  const def = CLOUD[provider]
  const body: Record<string, unknown> = { model, messages: wireMessages(messages, provider) }
  // With no tools (a plain JSON answer) the tool fields are left out; providers reject an empty list.
  if (tools.length > 0) {
    body.tools = tools.map((t) => ({ type: 'function', function: t }))
    body.tool_choice = 'auto'
  }
  // Low "thinking" keeps Gemini at a few seconds per step instead of 10-30.
  if (provider === 'gemini') body.reasoning_effort = 'low'
  // Groq counts the reply's maximum length against its per-minute token limit; keep it modest.
  if (provider === 'groq') body.max_tokens = 2000
  const started = Date.now()
  let response: Response
  try {
    response = await fetch(`${def.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(120_000),
    })
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  if (!response.ok) {
    // Gemini says how long to wait in the body ("retryDelay": "21s"); keep it for the retry.
    const text = await response.clone().text().catch(() => '')
    const delay = /retry(?:Delay"?\s*:\s*"| in )(\d+(?:\.\d+)?)s/i.exec(text)
    const error = await httpError(def.name, response)
    throw delay ? new ProviderError(error.message, error.kind, error.status, Date.now() + Number(delay[1]) * 1000) : error
  }
  const json = (await response.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  }
  const message = json.choices?.[0]?.message
  if (!message) throw new ProviderError(`${def.name} sent an empty reply`, 'other')
  return {
    message: { role: 'assistant', content: message.content ?? null, ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) },
    provider,
    model,
    usage: { inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 },
    seconds: (Date.now() - started) / 1000,
  }
}

/** Should a Gemini failure go to Groq? Rate limits, outages and network errors do. */
const worthFallback = (error: unknown): boolean =>
  error instanceof ProviderError && (error.kind === 'quota' || error.kind === 'network' || error.kind === 'auth' || (error.status ?? 0) >= 500)

/**
 * Sends one turn and returns the model's reply (text and/or tool calls), with token usage and time.
 * Gemini first; on a 429 it waits and retries once, then Groq answers. Messages with pictures stay on
 * Gemini, because the Groq fallback model cannot see images.
 */
export async function chatWithTools(messages: ToolMessage[], tools: ToolSpec[], options: ToolChatOptions): Promise<ToolChatResult> {
  const model = options.model || process.env.AMBER_MODEL || DEFAULT_MODEL
  const fallbackModel = options.fallbackModel || process.env.AMBER_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL
  const log = options.log ?? (() => undefined)
  const hasImages = messages.some((m) => m.role === 'user' && (m.images?.length ?? 0) > 0)
  const { gemini, groq } = options.keys

  let geminiError: unknown = null
  if (gemini) {
    try {
      await paceGemini(log)
      const result = await callOnce('gemini', gemini, model, messages, tools, options.signal)
      log(`answered by ${model} in ${result.seconds.toFixed(1)} s`)
      return result
    } catch (error) {
      geminiError = error
      if (error instanceof ProviderError && error.status === 429) {
        // Wait as long as Gemini asks (at most 20 s), or 5 s when it does not say.
        const asked = error.resetAt ? error.resetAt - Date.now() : 5000
        const wait = options.retryDelayMs ?? Math.min(20_000, Math.max(1000, asked))
        log(`${model}: 429 (rate limit), retrying once in ${Math.round(wait / 1000)} s`)
        await sleep(wait)
        try {
          geminiCalls.push(Date.now())
          const result = await callOnce('gemini', gemini, model, messages, tools, options.signal)
          log(`answered by ${model} on the retry in ${result.seconds.toFixed(1)} s`)
          return result
        } catch (retryError) {
          geminiError = retryError
        }
      }
      log(`${model} failed: ${error instanceof Error ? error.message : String(error)}`)
      if (!worthFallback(geminiError)) throw geminiError
    }
  }
  if (hasImages) throw geminiError ?? new ProviderError('Reading a photo needs a Gemini key (the fallback model cannot see images)', 'auth')
  if (!groq) throw geminiError ?? new ProviderError('No API key: set GEMINI_API_KEY or GROQ_API_KEY', 'auth')
  const result = await callOnce('groq', groq, fallbackModel, fitForGroq(messages, tools), tools, options.signal)
  log(`answered by ${fallbackModel} (Groq fallback) in ${result.seconds.toFixed(1)} s`)
  return result
}

/** Groq's free tier allows about 8,000 tokens a minute, so a request must stay well under that. */
const GROQ_REQUEST_TOKENS = 5_500
const estimateTokens = (value: unknown): number => Math.ceil(JSON.stringify(value).length / 3.5)

/** Shortens the oldest tool results (never the last two) until the request fits Groq's free limit. */
export function fitForGroq(messages: ToolMessage[], tools: ToolSpec[]): ToolMessage[] {
  const out = messages.map((m) => ({ ...m })) as ToolMessage[]
  const budget = GROQ_REQUEST_TOKENS - estimateTokens(tools)
  const toolIndexes = out.flatMap((m, i) => (m.role === 'tool' ? [i] : [])).slice(0, -2)
  for (const i of toolIndexes) {
    if (estimateTokens(out) <= budget) break
    const m = out[i] as { role: 'tool'; tool_call_id: string; content: string }
    if (m.content.length > 160) out[i] = { ...m, content: `${m.content.slice(0, 160)}… (shortened)` }
  }
  return out
}
