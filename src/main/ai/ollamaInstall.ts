import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app } from 'electron'
import type { OllamaInstallProgress } from '@shared/types'
import { emit } from '../events'
import { logActivity } from '../storage/db'
import { ollamaVersion, startOllama } from './ollama'

// First-run setup of the local AI engine. The official Ollama installer comes from the
// ollama/ollama GitHub release (the same file ollama.com/download serves). Before it runs, Amber
// checks its SHA-256 against the digest GitHub publishes and asks Windows to confirm the file is
// validly signed by "Ollama Inc.". The installer then opens with its normal window; it installs
// for your account only. Adapted from FAINT AI's engine setup.

const RELEASES_API = 'https://api.github.com/repos/ollama/ollama/releases/latest'
const ASSET = 'OllamaSetup.exe'

let controller: AbortController | null = null
let progress: OllamaInstallProgress = { phase: 'idle', version: null, receivedBytes: 0, totalBytes: null, message: null }

function publish(patch: Partial<OllamaInstallProgress>): void {
  progress = { ...progress, ...patch }
  emit({ type: 'ollama:install', progress })
}

interface Release {
  version: string
  url: string
  size: number
  sha256: string | null
}

/** Only a published, non-draft release with the official download address is accepted. */
export function parseRelease(json: unknown): Release {
  const r = (json ?? {}) as { tag_name?: string; draft?: boolean; prerelease?: boolean; assets?: { name?: string; size?: number; digest?: string | null; browser_download_url?: string }[] }
  if (r.draft || r.prerelease) throw new Error('The latest Ollama release information was not usable.')
  const version = (r.tag_name ?? '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+/.test(version)) throw new Error('The Ollama release has an unexpected version number.')
  const asset = r.assets?.find((a) => a.name === ASSET)
  if (!asset?.browser_download_url || !asset.size) throw new Error('The official Windows installer was not found in the latest Ollama release.')
  const url = new URL(asset.browser_download_url)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || !url.pathname.startsWith('/ollama/ollama/releases/download/')) {
    throw new Error('The installer link did not point to the official Ollama release.')
  }
  const digest = typeof asset.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest) : null
  return { version, url: url.toString(), size: asset.size, sha256: digest ? digest[1].toLowerCase() : null }
}

/** Windows' own signature check (WinVerifyTrust). The path is passed in an environment variable. */
function signedByOllama(file: string): Promise<boolean> {
  const script =
    "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:AMBER_VERIFY_PATH; " +
    "[pscustomobject]@{ status=[string]$s.Status; subject=$(if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { '' }) } | ConvertTo-Json -Compress"
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 90_000, env: { ...process.env, AMBER_VERIFY_PATH: file } },
      (error, stdout) => {
        if (error) return resolve(false)
        try {
          const r = JSON.parse(String(stdout).trim()) as { status?: string; subject?: string }
          const parts = (r.subject ?? '').split(/,\s*/).map((p) => p.trim())
          resolve(r.status === 'Valid' && parts.includes('CN=Ollama Inc.') && parts.includes('O=Ollama Inc.'))
        } catch {
          resolve(false)
        }
      },
    )
  })
}

function runInstaller(file: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    // The verified file, no arguments, no shell: the official installer window is shown.
    const child = spawn(file, [], { detached: true, stdio: 'ignore', windowsHide: false })
    child.once('error', reject)
    child.once('exit', (code) => resolve(code))
  })
}

export async function installOllama(): Promise<void> {
  if (controller) throw new Error('Setup is already running')
  if (await ollamaVersion()) {
    publish({ phase: 'done', message: 'Ollama is already running.' })
    return
  }
  controller = new AbortController()
  const signal = controller.signal
  const dir = join(app.getPath('temp'), 'amber-ollama-setup')
  const file = join(dir, ASSET)
  try {
    publish({ phase: 'resolving', receivedBytes: 0, totalBytes: null, message: 'Finding the latest official Ollama release…' })
    const response = await fetch(RELEASES_API, { signal, headers: { accept: 'application/vnd.github+json', 'user-agent': `Amber/${app.getVersion()}` } })
    if (response.status === 403 || response.status === 429) throw new Error('GitHub is limiting requests right now. Wait a few minutes and try again.')
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`)
    const release = parseRelease(await response.json())
    const free = await statfs(app.getPath('temp')).then((s) => s.bavail * s.bsize).catch(() => Infinity)
    if (free < release.size + 4 * 1024 ** 3) throw new Error('There is not enough free disk space (Ollama needs about 5.5 GB).')

    publish({ phase: 'downloading', version: release.version, totalBytes: release.size, message: `Downloading Ollama ${release.version}…` })
    await mkdir(dir, { recursive: true })
    const download = await fetch(release.url, { signal, redirect: 'follow' })
    if (!download.ok || !download.body) throw new Error(`The download failed (${download.status}).`)
    let received = 0
    let last = 0
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        received += chunk.byteLength
        if (Date.now() - last > 300) {
          last = Date.now()
          publish({ receivedBytes: received })
        }
        c.enqueue(chunk)
      },
    })
    await pipeline(Readable.fromWeb(download.body.pipeThrough(counter) as import('node:stream/web').ReadableStream), createWriteStream(file), { signal })
    publish({ receivedBytes: received })

    publish({ phase: 'verifying', message: 'Checking the file is the genuine, untouched Ollama installer…' })
    if (release.sha256) {
      const hash = createHash('sha256').update(await readFile(file)).digest('hex')
      if (hash !== release.sha256) throw new Error('The downloaded file does not match the official checksum. It was deleted and not run.')
    }
    if (!(await signedByOllama(file))) throw new Error('The downloaded file is not signed by Ollama Inc. It was deleted and not run.')
    logActivity('setup', `Downloaded and verified Ollama ${release.version}`)

    publish({ phase: 'installing', message: 'The Ollama installer is open. Follow its steps, then come back here.' })
    const code = await runInstaller(file)
    if (code === 2 || code === 5) {
      publish({ phase: 'cancelled', message: 'The installer was closed before it finished. You can try again any time.' })
      return
    }
    if (code !== 0) throw new Error(`The installer stopped with an error (code ${String(code)}).`)

    publish({ phase: 'starting', message: 'Starting Ollama…' })
    if (!(await ollamaVersion())) await startOllama()
    publish({ phase: 'done', message: 'Ollama is installed and running.' })
    logActivity('setup', 'Ollama installed')
  } catch (error) {
    if (signal.aborted) publish({ phase: 'cancelled', message: 'Setup was cancelled. Nothing was installed.' })
    else publish({ phase: 'failed', message: error instanceof Error ? error.message : String(error) })
  } finally {
    controller = null
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function cancelOllamaInstall(): void {
  controller?.abort()
}
