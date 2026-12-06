import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { CloudProviderId } from '@shared/types'
import { logActivity } from '../storage/db'
import { getSecret } from '../storage/secrets'
import { getSettings } from '../storage/settings'
import { CLOUD, secretName } from './cloud'
import { flagFromError } from './providerState'
import { isPaused, planRoute, pushStatus } from './router'
import { httpError } from './types'

/**
 * A small OpenAI-compatible server on 127.0.0.1 for Hermes. Hermes's model calls come here,
 * go through the same router and ZERO-COST policy as Amber's own chat, and are forwarded as-is
 * (tools included). Hermes only ever holds this per-session token, never a cloud key.
 */
let server: Server | null = null
let token = ''

export interface GatewayInfo {
  url: string
  token: string
}

export function gatewayInfo(): GatewayInfo | null {
  if (!server) return null
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}/v1`, token }
}

function authorized(req: IncomingMessage): boolean {
  const header = req.headers.authorization ?? ''
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ''))
  const expected = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const fail = (res: ServerResponse, status: number, message: string): void =>
  sendJson(res, status, { error: { message, type: 'amber_gateway_error', code: status } })

async function readBody(req: IncomingMessage, limit = 8 * 1024 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new Error('Request too large')
    chunks.push(chunk as Buffer)
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Body must be a JSON object')
  return parsed as Record<string, unknown>
}

interface Upstream {
  url: string
  headers: Record<string, string>
  model: string
  label: string
}

async function upstreamFor(provider: string, model: string): Promise<Upstream> {
  if (provider === 'ollama') {
    return { url: `${getSettings().ai.ollamaUrl}/v1/chat/completions`, headers: {}, model, label: `Ollama ${model}` }
  }
  const def = CLOUD[provider as CloudProviderId]
  if (def.protocol !== 'openai') throw new Error(`${def.name} cannot be used through the gateway`)
  const key = await getSecret(secretName(def.id))
  if (!key) throw new Error(`No API key saved for ${def.name}`)
  return { url: `${def.baseUrl}/chat/completions`, headers: { authorization: `Bearer ${key}` }, model, label: `${def.name} ${model}` }
}

async function forward(up: Upstream, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  return fetch(up.url, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', ...up.headers },
    body: JSON.stringify({ ...body, model: up.model }),
  })
}

async function pipe(response: Response, res: ServerResponse): Promise<void> {
  res.writeHead(response.status, {
    'content-type': response.headers.get('content-type') ?? 'application/json',
    'cache-control': 'no-cache',
  })
  if (!response.body) {
    res.end()
    return
  }
  Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res)
}

async function handleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (isPaused()) return fail(res, 503, 'Amber is paused')
  let body: Record<string, unknown>
  try {
    body = await readBody(req)
  } catch (error) {
    return fail(res, 400, error instanceof Error ? error.message : 'Bad request')
  }
  const plan = await planRoute()
  if (plan.blocked) {
    logActivity('blocked', `Hermes request refused: ${plan.reason ?? 'no eligible provider'}`)
    return fail(res, 403, `Amber refused this request: ${plan.reason ?? 'no eligible provider'}`)
  }
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const settings = getSettings()
  try {
    let up = await upstreamFor(plan.provider, plan.model)
    let response = await forward(up, body, controller.signal).catch(() => null)
    const cloudFailed = plan.provider !== 'ollama' && (!response || !response.ok)
    if (cloudFailed && settings.ai.mode === 'hybrid') {
      if (response) flagFromError(plan.provider as CloudProviderId, await httpError(CLOUD[plan.provider as CloudProviderId].name, response))
      up = await upstreamFor('ollama', settings.ai.localModel)
      response = await forward(up, body, controller.signal).catch(() => null)
      void pushStatus()
    }
    if (!response) return fail(res, 502, `Could not reach ${up.label}`)
    logActivity('gateway', `Hermes → ${up.label} (${response.status})`)
    await pipe(response, res)
  } catch (error) {
    if (!res.headersSent) fail(res, 502, error instanceof Error ? error.message : 'Gateway error')
    else res.end()
  }
}

export async function startGateway(): Promise<GatewayInfo> {
  const existing = gatewayInfo()
  if (existing) return existing
  token = randomBytes(24).toString('hex')
  server = createServer((req, res) => {
    if (!authorized(req)) return fail(res, 401, 'Missing or wrong gateway token')
    const path = (req.url ?? '').split('?')[0].replace(/\/+$/, '')
    if (req.method === 'GET' && path === '/v1/models') {
      return sendJson(res, 200, { object: 'list', data: [{ id: 'amber', object: 'model', owned_by: 'amber' }] })
    }
    if (req.method === 'POST' && path === '/v1/chat/completions') {
      void handleChat(req, res)
      return
    }
    fail(res, 404, 'Not found')
  })
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', () => resolve())
  })
  return gatewayInfo()!
}

export function stopGateway(): void {
  server?.close()
  server = null
  token = ''
}
