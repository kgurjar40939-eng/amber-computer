// Runs in an Electron utility process: a crash in the native speech engine can never take
// Amber down. Audio arrives as 16 kHz mono Float32 chunks; transcripts go back to the host.
import { createRequire } from 'node:module'
import { join } from 'node:path'

interface SpeechSegment {
  start: number
  samples: Float32Array
}

interface Sherpa {
  OfflineRecognizer: new (config: unknown) => {
    createStream(): { acceptWaveform(o: { sampleRate: number; samples: Float32Array }): void }
    decode(stream: unknown): void
    getResult(stream: unknown): { text?: string }
  }
  Vad: new (
    config: unknown,
    bufferSeconds: number,
  ) => {
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    isDetected(): boolean
    front(enableExternalBuffer?: boolean): SpeechSegment
    pop(): void
    reset(): void
  }
}

type InMessage =
  | { type: 'init'; dir: string; language: string; threads: number }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'mute'; muted: boolean }
  | { type: 'reset' }

const SAMPLE_RATE = 16_000
const WINDOW = 512 // Silero's window size at 16 kHz

const port = process.parentPort
let recognizer: InstanceType<Sherpa['OfflineRecognizer']> | null = null
let vad: InstanceType<Sherpa['Vad']> | null = null
let muted = false
let speaking = false
let pending = new Float32Array(0)

// Whisper sometimes "hears" these in silence or noise; they are never real requests.
const NOISE = /^[\s.,!?…-]*$|^\[.*\]$|^\(.*\)$|^(thank you|thanks for watching|you)[.!]?$/i

function post(message: unknown): void {
  port.postMessage(message)
}

function init(dir: string, language: string, threads: number): void {
  // Resolves packages from <dir>\node_modules, where the voice pack was unpacked.
  const require = createRequire(join(dir, 'loader.js'))
  const sherpa = require('sherpa-onnx-node') as Sherpa
  const models = join(dir, 'models')
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      whisper: {
        encoder: join(models, 'whisper-base', 'encoder.int8.onnx'),
        decoder: join(models, 'whisper-base', 'decoder.int8.onnx'),
        language: language === 'auto' ? '' : language,
        task: 'transcribe',
        tailPaddings: -1,
      },
      tokens: join(models, 'whisper-base', 'tokens.txt'),
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
  })
  vad = new sherpa.Vad(
    {
      sileroVad: {
        model: join(models, 'silero_vad.onnx'),
        threshold: 0.5,
        minSilenceDuration: 0.6,
        minSpeechDuration: 0.25,
        maxSpeechDuration: 20,
        windowSize: WINDOW,
      },
      sampleRate: SAMPLE_RATE,
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
    },
    60,
  )
}

function transcribe(samples: Float32Array): void {
  if (!recognizer || samples.length < SAMPLE_RATE * 0.3) return
  const started = Date.now()
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples })
  recognizer.decode(stream)
  const text = (recognizer.getResult(stream).text ?? '').trim()
  if (text && !NOISE.test(text)) {
    post({ type: 'transcript', text, seconds: samples.length / SAMPLE_RATE, ms: Date.now() - started })
  }
}

function accept(samples: Float32Array): void {
  if (!vad) return
  const merged = new Float32Array(pending.length + samples.length)
  merged.set(pending)
  merged.set(samples, pending.length)
  let offset = 0
  while (offset + WINDOW <= merged.length) {
    vad.acceptWaveform(merged.subarray(offset, offset + WINDOW))
    offset += WINDOW
    const detected = vad.isDetected()
    if (detected !== speaking) {
      speaking = detected
      post({ type: 'speech', speaking })
    }
    while (!vad.isEmpty()) {
      const segment = vad.front(false)
      vad.pop()
      transcribe(new Float32Array(segment.samples))
    }
  }
  pending = merged.slice(offset)
}

port.on('message', (event: { data: InMessage }) => {
  const message = event.data
  try {
    switch (message.type) {
      case 'init':
        init(message.dir, message.language, message.threads)
        post({ type: 'ready' })
        break
      case 'audio':
        if (!muted) accept(message.samples)
        break
      case 'mute':
        muted = message.muted
        if (muted) {
          vad?.reset()
          pending = new Float32Array(0)
          if (speaking) {
            speaking = false
            post({ type: 'speech', speaking: false })
          }
        }
        break
      case 'reset':
        vad?.reset()
        pending = new Float32Array(0)
        break
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
})
