import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { HermesCommand, HermesMemory, HermesStatus } from '@shared/types'
import { startGateway, stopGateway, gatewayInfo } from '../ai/gateway'
import { sse } from '../ai/stream'
import { httpError, ProviderError, toProviderError, type ChatTurn, type OnToken } from '../ai/types'
import { emit } from '../events'
import { setService } from '../services'
import { logActivity } from '../storage/db'
import { getSettings } from '../storage/settings'

// Facts from the Hermes Agent docs (hermes-agent.nousresearch.com, read 1 Dec 2026):
// install command, %LOCALAPPDATA%\hermes as the default home, config.yaml + .env inside it,
// API_SERVER_* variables (port 8642, bearer key), OPENAI_BASE_URL/OPENAI_API_KEY for a custom
// endpoint, memories/MEMORY.md and USER.md. `hermes gateway run` as the command that serves
// the /v1 API, and the model name "hermes-agent", are not confirmed by the docs yet.

export const HERMES_INSTALL_COMMAND = 'iex (irm https://hermes-agent.nousresearch.com/install.ps1)'
const MODEL_NAME = 'hermes-agent'

let child: ChildProcess | null = null
let apiKey = ''
let lastError: string | null = null
let cachedVersion: string | null = null
const activeChats = new Set<AbortController>()

const localAppData = (): string => process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')

export function hermesHome(): string {
  return getSettings().hermes.isolatedHome ? join(app.getPath('userData'), 'hermes') : join(localAppData(), 'hermes')
}

const apiUrl = (): string => `http://127.0.0.1:${getSettings().hermes.port}/v1`

export function hermesExecutable(): string | null {
  const bin = join(localAppData(), 'hermes', 'bin')
  for (const name of ['hermes.exe', 'hermes.cmd', 'hermes.bat', 'hermes.ps1']) {
    const p = join(bin, name)
    if (existsSync(p) && !name.endsWith('.ps1')) return p
  }
  return null
}

const needsShell = (exe: string): boolean => /\.(cmd|bat)$/i.test(exe)
const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')

function runCli(args: string[], timeoutMs = 60_000): Promise<string> {
  const exe = hermesExecutable()
  if (!exe) return Promise.reject(new Error('Hermes is not installed'))
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        shell: needsShell(exe),
        env: { ...process.env, HERMES_HOME: hermesHome(), NO_COLOR: '1' },
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        const out = stripAnsi(`${stdout}${stderr ? `\n${stderr}` : ''}`).trim()
        if (error && !out) reject(error)
        else resolve(out || '(no output)')
      },
    )
  })
}

const isRunning = (): boolean => child !== null && child.exitCode === null

async function apiAnswers(): Promise<boolean> {
  try {
    const response = await fetch(`${apiUrl()}/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(1500),
    })
    return response.ok
  } catch {
    return false
  }
}

export async function hermesStatus(): Promise<HermesStatus> {
  const exe = hermesExecutable()
  if (exe && cachedVersion === null) cachedVersion = await runCli(['--version'], 20_000).then((v) => v.split('\n')[0]).catch(() => null)
  const running = isRunning()
  const status: HermesStatus = {
    installed: exe !== null,
    executable: exe,
    version: cachedVersion,
    running,
    startedByAmber: running,
    home: hermesHome(),
    apiUrl: apiUrl(),
    gatewayUrl: gatewayInfo()?.url ?? null,
    error: lastError,
    installCommand: HERMES_INSTALL_COMMAND,
  }
  setService('hermes', exe ? (running ? 'running' : 'stopped') : 'not-installed')
  return status
}

const pushStatus = async (): Promise<void> => emit({ type: 'hermes:status', status: await hermesStatus() })

/** Writes Hermes's config in Amber's isolated home so its model calls use Amber's gateway. */
async function writeIsolatedConfig(gatewayUrl: string): Promise<void> {
  const home = hermesHome()
  await mkdir(join(home, 'memories'), { recursive: true })
  const yaml = [
    '# Written by Amber each time it starts Hermes. Edits here are replaced.',
    '# Model calls go to Amber\'s local gateway, which applies the ZERO-COST policy.',
    'model:',
    '  provider: custom',
    `  base_url: ${gatewayUrl}`,
    '  default: amber',
    'memory:',
    '  memory_enabled: true',
    '  user_profile_enabled: true',
    '  write_approval: true',
    '',
  ].join('\n')
  await writeFile(join(home, 'config.yaml'), yaml, 'utf8')
}

export async function startHermes(): Promise<HermesStatus> {
  if (isRunning()) return hermesStatus()
  const exe = hermesExecutable()
  if (!exe) throw new Error('Hermes is not installed. Run the install command shown on this screen, then press Start.')
  lastError = null
  const gateway = await startGateway()
  if (getSettings().hermes.isolatedHome) await writeIsolatedConfig(gateway.url)
  apiKey = randomBytes(24).toString('hex')
  const { port } = getSettings().hermes
  let stderr = ''
  child = spawn(exe, ['gateway', 'run'], {
    windowsHide: true,
    shell: needsShell(exe),
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      HERMES_HOME: hermesHome(),
      API_SERVER_ENABLED: 'true',
      API_SERVER_KEY: apiKey,
      API_SERVER_HOST: '127.0.0.1',
      API_SERVER_PORT: String(port),
      API_SERVER_MODEL_NAME: MODEL_NAME,
      OPENAI_BASE_URL: gateway.url,
      OPENAI_API_KEY: gateway.token,
      NO_COLOR: '1',
    },
  })
  child.stderr?.on('data', (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-2000)
  })
  child.once('exit', (code) => {
    if (code && code !== 0) lastError = `Hermes exited (code ${code}). ${stripAnsi(stderr).trim().split('\n').slice(-3).join(' ')}`
    child = null
    void pushStatus()
  })
  logActivity('hermes', `Started Hermes (home ${hermesHome()})`)
  for (let i = 0; i < 120; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    if (!isRunning()) break
    if (await apiAnswers()) {
      await pushStatus()
      return hermesStatus()
    }
  }
  if (isRunning()) lastError = 'Hermes is running but its API server did not answer on port ' + port + '. Run "Doctor" below for details.'
  await pushStatus()
  return hermesStatus()
}

function killTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve())
  })
}

export async function stopHermes(): Promise<HermesStatus> {
  for (const c of activeChats) c.abort()
  if (child?.pid) await killTree(child.pid)
  child = null
  stopGateway()
  logActivity('hermes', 'Stopped Hermes')
  await pushStatus()
  return hermesStatus()
}

/** Cancels every running request and kills the Hermes process tree at once. */
export async function emergencyStop(): Promise<HermesStatus> {
  logActivity('hermes', 'Emergency stop')
  return stopHermes()
}

export function stopHermesOnExit(): void {
  for (const c of activeChats) c.abort()
  if (child?.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })
  stopGateway()
}

/** Agent chat through Hermes's OpenAI-compatible API server, streamed. */
export async function hermesChat(turns: ChatTurn[], onToken: OnToken, signal: AbortSignal): Promise<void> {
  if (!isRunning()) throw new ProviderError('Hermes is not running. Start it on the Hermes screen.', 'other')
  const controller = new AbortController()
  const abort = (): void => controller.abort()
  signal.addEventListener('abort', abort)
  activeChats.add(controller)
  try {
    let response: Response
    try {
      response = await fetch(`${apiUrl()}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: MODEL_NAME, messages: turns, stream: true }),
      })
    } catch (error) {
      throw toProviderError('Hermes', error)
    }
    if (!response.ok) throw await httpError('Hermes', response)
    if (!response.body) throw new ProviderError('Hermes sent an empty reply', 'other')
    const type = response.headers.get('content-type') ?? ''
    if (!type.includes('event-stream')) {
      const json = (await response.json()) as { choices?: { message?: { content?: string } }[] }
      const text = json.choices?.[0]?.message?.content ?? ''
      if (text) onToken(text)
      return
    }
    try {
      for await (const message of sse(response.body)) {
        if (message.data === '[DONE]') break
        const json = JSON.parse(message.data) as { choices?: { delta?: { content?: string } }[] }
        const token = json.choices?.[0]?.delta?.content ?? ''
        if (token) onToken(token)
      }
    } catch (error) {
      throw toProviderError('Hermes', error)
    }
  } finally {
    signal.removeEventListener('abort', abort)
    activeChats.delete(controller)
  }
}

export async function hermesMemory(): Promise<HermesMemory> {
  const dir = join(hermesHome(), 'memories')
  const read = (name: string): Promise<string> => readFile(join(dir, name), 'utf8').catch(() => '')
  const [memory, user] = await Promise.all([read('MEMORY.md'), read('USER.md')])
  return { memory, user }
}

/** Empties Hermes's two memory files. Nothing else in its home is touched. */
export async function clearHermesMemory(): Promise<HermesMemory> {
  const dir = join(hermesHome(), 'memories')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'MEMORY.md'), '', 'utf8')
  await writeFile(join(dir, 'USER.md'), '', 'utf8')
  logActivity('hermes', 'Cleared Hermes memory files')
  return hermesMemory()
}

const COMMANDS: Record<HermesCommand, string[]> = {
  skills: ['skills', 'list'],
  cron: ['cron', 'list'],
  version: ['--version'],
  doctor: ['doctor'],
}

/** Fixed, read-only CLI commands. Amber never passes free text to the Hermes CLI. */
export async function runHermesCommand(command: HermesCommand): Promise<string> {
  const args = COMMANDS[command]
  if (!args) throw new Error('Unknown command')
  return runCli(args)
}
