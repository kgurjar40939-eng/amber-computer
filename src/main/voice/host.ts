import { cpus } from 'node:os'
import { join } from 'node:path'
import { utilityProcess, type UtilityProcess } from 'electron'
import type { VoiceStatus } from '@shared/types'
import { emit } from '../events'
import { setService } from '../services'
import { logActivity } from '../storage/db'
import { getSettings } from '../storage/settings'
import { allPacksInstalled, installPacks, packList, voiceDir } from './packs'

let worker: UtilityProcess | null = null
let ready = false
let installing = false
let installProgress: string | null = null
let lastError: string | null = null

export function voiceStatus(): VoiceStatus {
  return {
    engineInstalled: allPacksInstalled(),
    installing,
    installProgress,
    packs: packList(),
    listening: worker !== null && ready,
    error: lastError,
  }
}

function push(): void {
  const status = voiceStatus()
  setService('voice', !status.engineInstalled ? 'not-installed' : status.listening ? 'listening' : worker ? 'loading' : 'off')
  emit({ type: 'voice:status', status })
}

export async function installVoice(): Promise<VoiceStatus> {
  if (installing) return voiceStatus()
  installing = true
  lastError = null
  push()
  try {
    logActivity('voice', 'Downloading voice engine and models')
    let last = 0
    await installPacks((line) => {
      installProgress = line
      if (Date.now() - last > 300) {
        last = Date.now()
        push()
      }
    })
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  } finally {
    installing = false
    installProgress = null
    push()
  }
  return voiceStatus()
}

interface WorkerMessage {
  type: 'ready' | 'speech' | 'transcript' | 'error'
  speaking?: boolean
  text?: string
  message?: string
}

/** Starts the speech worker. Microphone audio never leaves this computer. */
export async function startVoice(): Promise<VoiceStatus> {
  if (worker) return voiceStatus()
  if (!allPacksInstalled()) throw new Error('Download the voice engine first')
  lastError = null
  ready = false
  const w = utilityProcess.fork(join(__dirname, 'voiceWorker.js'), [], { serviceName: 'Amber voice', stdio: 'ignore' })
  worker = w
  push()
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The voice engine did not start within 60 seconds')), 60_000)
    w.on('message', (message: WorkerMessage) => {
      switch (message.type) {
        case 'ready':
          ready = true
          clearTimeout(timer)
          push()
          resolve()
          break
        case 'speech':
          emit({ type: 'voice:speech', speaking: Boolean(message.speaking) })
          break
        case 'transcript':
          if (message.text) emit({ type: 'voice:transcript', text: message.text })
          break
        case 'error':
          lastError = message.message ?? 'Voice engine error'
          clearTimeout(timer)
          if (!ready) reject(new Error(lastError))
          push()
          break
      }
    })
    w.once('exit', (code) => {
      clearTimeout(timer)
      if (worker === w) {
        worker = null
        ready = false
        if (code !== 0) lastError = lastError ?? `The voice engine stopped unexpectedly (code ${code})`
        push()
      }
      reject(new Error(lastError ?? 'The voice engine stopped'))
    })
    const threads = Math.max(1, Math.min(4, cpus().length - 2))
    w.postMessage({ type: 'init', dir: voiceDir(), language: getSettings().voice.language, threads })
  }).catch((error: unknown) => {
    lastError = error instanceof Error ? error.message : String(error)
    stopVoice()
    throw error
  })
  logActivity('voice', 'Voice started')
  return voiceStatus()
}

export function stopVoice(): VoiceStatus {
  const w = worker
  worker = null
  ready = false
  w?.kill()
  push()
  return voiceStatus()
}

export function pushAudio(samples: Float32Array): void {
  if (worker && ready) worker.postMessage({ type: 'audio', samples })
}

export function setVoiceMuted(muted: boolean): void {
  worker?.postMessage({ type: 'mute', muted })
}

/** Language changes need a fresh recogniser. */
export function restartVoiceIfRunning(): void {
  if (!worker) return
  stopVoice()
  void startVoice().catch(() => undefined)
}

export function initVoiceStatus(): void {
  push()
}
