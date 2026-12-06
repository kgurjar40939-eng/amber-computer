import type { CloudModel, CloudProviderId, ProviderTest } from '@shared/types'
import { getSecret } from '../storage/secrets'
import { sse } from './stream'
import { httpError, ProviderError, toProviderError, type ChatProvider, type ChatRequest, type ChatResult, type ChatTurn, type OnToken } from './types'
import { CLOUD, type CloudDef } from './providers'

// The service list lives in providers.ts (no Electron imports) so the agent core can share it.
export { CLOUD, type CloudDef }

export const secretName = (id: CloudProviderId): string => `provider:${id}`

async function keyFor(def: CloudDef): Promise<string> {
  const key = await getSecret(secretName(def.id))
  if (!key) throw new ProviderError(`No API key saved for ${def.name}`, 'auth')
  return key
}

function headers(def: CloudDef, key: string): Record<string, string> {
  if (def.protocol === 'anthropic') {
    return { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }
  }
  const h: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${key}` }
  if (def.id === 'openrouter') h['x-title'] = 'Amber Computer'
  return h
}

/** Model list straight from the provider; OpenRouter also reports which ones cost nothing. */
export async function listCloudModels(id: CloudProviderId): Promise<CloudModel[]> {
  const def = CLOUD[id]
  const key = await keyFor(def)
  let response: Response
  try {
    response = await fetch(`${def.baseUrl}/models`, { headers: headers(def, key), signal: AbortSignal.timeout(15_000) })
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  if (!response.ok) throw await httpError(def.name, response)
  const json = (await response.json()) as {
    data?: { id: string; pricing?: { prompt?: string; completion?: string } }[]
  }
  return (json.data ?? [])
    .map((m) => ({
      id: m.id.replace(/^models\//, ''),
      free: id === 'openrouter' ? Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0 : false,
    }))
    .sort((a, b) => Number(b.free) - Number(a.free) || a.id.localeCompare(b.id))
}

export async function testCloud(id: CloudProviderId): Promise<ProviderTest> {
  try {
    const models = await listCloudModels(id)
    const free = models.filter((m) => m.free).length
    const detail =
      id === 'openrouter'
        ? `Key accepted. ${models.length} models, ${free} of them free.`
        : `Key accepted. ${models.length} models available.`
    return { ok: true, detail }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

/** OpenAI-style messages: a turn with pictures becomes a list of text and image parts. */
function openAiMessages(turns: ChatTurn[]): unknown[] {
  return turns.map(({ role, content, images }) =>
    images?.length
      ? { role, content: [{ type: 'text', text: content }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))] }
      : { role, content },
  )
}

/** Anthropic messages: pictures go first as base64 image blocks, then the text. */
function anthropicMessages(turns: ChatTurn[]): unknown[] {
  return turns.map(({ role, content, images }) =>
    images?.length
      ? { role, content: [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: content }] }
      : { role, content },
  )
}

async function chatOpenAi(def: CloudDef, request: ChatRequest, onToken: OnToken, signal: AbortSignal): Promise<ChatResult> {
  const key = await keyFor(def)
  let response: Response
  try {
    response = await fetch(`${def.baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: headers(def, key),
      body: JSON.stringify({ model: request.model, messages: openAiMessages(request.messages), stream: true }),
    })
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  if (!response.ok) throw await httpError(def.name, response)
  if (!response.body) throw new ProviderError(`${def.name} sent an empty reply`, 'other')
  let content = ''
  try {
    for await (const message of sse(response.body)) {
      if (message.data === '[DONE]') break
      const json = JSON.parse(message.data) as {
        choices?: { delta?: { content?: string } }[]
        error?: { message?: string; code?: number }
      }
      if (json.error) {
        const code = json.error.code ?? 0
        const kind = code === 429 ? 'quota' : code === 402 ? 'paid' : 'other'
        throw new ProviderError(`${def.name}: ${json.error.message ?? 'error'}`, kind, code || null)
      }
      const token = json.choices?.[0]?.delta?.content ?? ''
      if (token) {
        content += token
        onToken(token)
      }
    }
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  return { content, tokensPerSecond: null }
}

async function chatAnthropic(def: CloudDef, request: ChatRequest, onToken: OnToken, signal: AbortSignal): Promise<ChatResult> {
  const key = await keyFor(def)
  const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const messages = request.messages.filter((m) => m.role !== 'system')
  let response: Response
  try {
    response = await fetch(`${def.baseUrl}/messages`, {
      method: 'POST',
      signal,
      headers: headers(def, key),
      body: JSON.stringify({ model: request.model, system, messages: anthropicMessages(messages), max_tokens: 4096, stream: true }),
    })
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  if (!response.ok) throw await httpError(def.name, response)
  if (!response.body) throw new ProviderError(`${def.name} sent an empty reply`, 'other')
  let content = ''
  try {
    for await (const message of sse(response.body)) {
      const json = JSON.parse(message.data) as { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } }
      if (json.type === 'error') throw new ProviderError(`${def.name}: ${json.error?.message ?? 'error'}`, 'other')
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && json.delta.text) {
        content += json.delta.text
        onToken(json.delta.text)
      }
    }
  } catch (error) {
    throw toProviderError(def.name, error)
  }
  return { content, tokensPerSecond: null }
}

export function cloudProvider(id: CloudProviderId): ChatProvider {
  const def = CLOUD[id]
  return {
    id,
    chat: (request, onToken, signal) =>
      def.protocol === 'anthropic' ? chatAnthropic(def, request, onToken, signal) : chatOpenAi(def, request, onToken, signal),
  }
}
