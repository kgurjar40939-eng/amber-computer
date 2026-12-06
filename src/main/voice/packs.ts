import { execFile } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app } from 'electron'
import type { VoicePack } from '@shared/types'

// The voice engine is never bundled in the installer: sherpa-onnx's Windows library embeds
// espeak-ng (GPL-3). Amber downloads it on request into %APPDATA%\Amber\voice\ after showing
// the licences. Sources: the npm registry and the sherpa-onnx model repositories.

export const voiceDir = (): string => join(app.getPath('userData'), 'voice')
export const modelDir = (): string => join(voiceDir(), 'models')

interface FileSpec {
  url: string
  /** Path inside voiceDir. For npm packages, the folder the package is unpacked into. */
  target: string
  kind: 'file' | 'npm'
  sizeBytes: number
}

interface PackSpec {
  id: string
  name: string
  license: string
  files: FileSpec[]
}

const SHERPA_VERSION = '2.0.3'

export const PACKS: PackSpec[] = [
  {
    id: 'engine',
    name: `sherpa-onnx ${SHERPA_VERSION} voice engine`,
    license: 'Apache-2.0, with an embedded GPL-3 component (espeak-ng)',
    files: [
      {
        url: `https://registry.npmjs.org/sherpa-onnx-node/-/sherpa-onnx-node-${SHERPA_VERSION}.tgz`,
        target: 'node_modules/sherpa-onnx-node',
        kind: 'npm',
        sizeBytes: 74_362,
      },
      {
        url: `https://registry.npmjs.org/sherpa-onnx-win-x64/-/sherpa-onnx-win-x64-${SHERPA_VERSION}.tgz`,
        target: 'node_modules/sherpa-onnx-win-x64',
        kind: 'npm',
        sizeBytes: 23_449_661,
      },
    ],
  },
  {
    id: 'vad',
    name: 'Silero voice activity detector',
    license: 'MIT',
    files: [
      {
        url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
        target: 'models/silero_vad.onnx',
        kind: 'file',
        sizeBytes: 643_854,
      },
    ],
  },
  {
    id: 'whisper-base',
    name: 'Whisper base (int8, multilingual: English + Hindi)',
    license: 'MIT (OpenAI Whisper)',
    files: [
      {
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/resolve/main/base-encoder.int8.onnx',
        target: 'models/whisper-base/encoder.int8.onnx',
        kind: 'file',
        sizeBytes: 29_120_534,
      },
      {
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/resolve/main/base-decoder.int8.onnx',
        target: 'models/whisper-base/decoder.int8.onnx',
        kind: 'file',
        sizeBytes: 130_672_026,
      },
      {
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/resolve/main/base-tokens.txt',
        target: 'models/whisper-base/tokens.txt',
        kind: 'file',
        sizeBytes: 816_730,
      },
    ],
  },
]

const installedFile = (f: FileSpec): boolean =>
  existsSync(join(voiceDir(), f.target, ...(f.kind === 'npm' ? ['package.json'] : [])))

export function packList(): VoicePack[] {
  return PACKS.map((p) => ({
    id: p.id,
    name: p.name,
    license: p.license,
    sizeBytes: p.files.reduce((n, f) => n + f.sizeBytes, 0),
    installed: p.files.every(installedFile),
  }))
}

export const allPacksInstalled = (): boolean => packList().every((p) => p.installed)

async function download(url: string, dest: string, onBytes: (n: number) => void): Promise<void> {
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}) for ${url}`)
  const temp = `${dest}.part`
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      onBytes(chunk.byteLength)
      controller.enqueue(chunk)
    },
  })
  await pipeline(Readable.fromWeb(response.body.pipeThrough(counter) as import('node:stream/web').ReadableStream), createWriteStream(temp))
  await rename(temp, dest)
}

/**
 * Unpacks an npm tarball with Windows' built-in tar.exe (no extra libraries). The full path
 * matters: a bare "tar" can resolve to Git's GNU tar, which reads "C:" as a remote host.
 */
function untar(archive: string, into: string): Promise<void> {
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xzf', archive, '-C', into], { windowsHide: true }, (error) => (error ? reject(error) : resolve()))
  })
}

/** Downloads whatever is missing. Progress is reported as a short human-readable line. */
export async function installPacks(onProgress: (line: string) => void): Promise<void> {
  const root = voiceDir()
  const missing = PACKS.flatMap((p) => p.files.filter((f) => !installedFile(f)))
  const total = missing.reduce((n, f) => n + f.sizeBytes, 0)
  let done = 0
  const mb = (n: number): string => (n / 1024 / 1024).toFixed(0)
  for (const f of missing) {
    const target = join(root, f.target)
    if (f.kind === 'file') {
      await mkdir(join(target, '..'), { recursive: true })
      await download(f.url, target, (n) => {
        done += n
        onProgress(`Downloading ${mb(done)} of ${mb(total)} MB`)
      })
    } else {
      const staging = join(root, 'staging')
      await rm(staging, { recursive: true, force: true })
      await mkdir(staging, { recursive: true })
      const archive = join(staging, 'package.tgz')
      await download(f.url, archive, (n) => {
        done += n
        onProgress(`Downloading ${mb(done)} of ${mb(total)} MB`)
      })
      onProgress('Unpacking the voice engine')
      await untar(archive, staging)
      await mkdir(join(target, '..'), { recursive: true })
      await rm(target, { recursive: true, force: true })
      await rename(join(staging, 'package'), target)
      await rm(staging, { recursive: true, force: true })
    }
  }
  onProgress('Voice engine ready')
}
