import { create } from 'zustand'
import { speakable } from '@shared/speech'
import type { ChatMessage } from '@shared/types'
import { onAmberEvent, useStore } from './store'

// Voice chat in the renderer: microphone → 16 kHz PCM → main process (speech engine in a
// utility process) → transcript → chat. Replies are spoken with Windows' own voices
// (Web Speech → SAPI). Audio is never stored and never leaves the computer.

interface VoiceUi {
  active: boolean
  /** chat: a spoken conversation. dictate: your words are typed into the message box. */
  mode: 'chat' | 'dictate'
  starting: boolean
  level: number
  userSpeaking: boolean
  amberSpeaking: boolean
  lastTranscript: string | null
  error: string | null
}

export const useVoice = create<VoiceUi>(() => ({
  active: false,
  mode: 'chat',
  starting: false,
  level: 0,
  userSpeaking: false,
  amberSpeaking: false,
  lastTranscript: null,
  error: null,
}))

let stream: MediaStream | null = null
let dictationListener: ((text: string) => void) | null = null
let context: AudioContext | null = null
let processor: ScriptProcessorNode | null = null
let lastLevelAt = 0

export function availableVoices(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices() ?? []
}

function pickVoice(): SpeechSynthesisVoice | null {
  const { voice } = useStore.getState().settings
  const voices = availableVoices()
  if (voice.ttsVoice) {
    const chosen = voices.find((v) => v.voiceURI === voice.ttsVoice)
    if (chosen) return chosen
  }
  const lang = voice.language === 'hi' ? 'hi' : 'en'
  return voices.find((v) => v.lang.toLowerCase().startsWith(lang)) ?? voices[0] ?? null
}

export function speak(text: string): void {
  const synth = window.speechSynthesis
  const clean = speakable(text)
  if (!synth || !clean) return
  synth.cancel()
  const { voice } = useStore.getState().settings
  const utterance = new SpeechSynthesisUtterance(clean)
  const chosen = pickVoice()
  if (chosen) {
    utterance.voice = chosen
    utterance.lang = chosen.lang
  }
  utterance.rate = voice.rate
  utterance.volume = voice.volume
  const halfDuplex = !voice.interruptBySpeaking
  utterance.onstart = () => {
    useVoice.setState({ amberSpeaking: true })
    if (halfDuplex && useVoice.getState().active) window.amber.voice.setMuted(true)
  }
  const end = (): void => {
    useVoice.setState({ amberSpeaking: false })
    if (useVoice.getState().active) window.amber.voice.setMuted(false)
  }
  utterance.onend = end
  utterance.onerror = end
  synth.speak(utterance)
}

/** Stops Amber talking and, if it is still writing, stops the reply too. */
export function interrupt(): void {
  window.speechSynthesis?.cancel()
  useVoice.setState({ amberSpeaking: false })
  if (useVoice.getState().active) window.amber.voice.setMuted(false)
  void useStore.getState().stop()
}

export function startVoiceChat(): Promise<void> {
  return startListening('chat')
}

/** Dictation: what you say is typed into the message box, ready to edit before sending. */
export function startDictation(onText: (text: string) => void): Promise<void> {
  dictationListener = onText
  return startListening('dictate')
}

async function startListening(mode: 'chat' | 'dictate'): Promise<void> {
  if (useVoice.getState().active || useVoice.getState().starting) return
  useVoice.setState({ starting: true, error: null, mode })
  try {
    const status = await window.amber.voice.status()
    if (!status.engineInstalled) throw new Error('Download the voice engine on the Voice screen first.')
    await window.amber.voice.start()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    // Chromium resamples the microphone to the context rate, so this delivers 16 kHz directly.
    context = new AudioContext({ sampleRate: 16_000 })
    const source = context.createMediaStreamSource(stream)
    processor = context.createScriptProcessor(4096, 1, 1)
    const silent = context.createGain()
    silent.gain.value = 0
    processor.onaudioprocess = (event) => {
      const samples = new Float32Array(event.inputBuffer.getChannelData(0))
      window.amber.voice.audio(samples)
      const now = performance.now()
      if (now - lastLevelAt > 80) {
        lastLevelAt = now
        let sum = 0
        for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
        useVoice.setState({ level: Math.min(1, Math.sqrt(sum / samples.length) * 6) })
      }
    }
    source.connect(processor)
    processor.connect(silent)
    silent.connect(context.destination)
    useVoice.setState({ active: true, starting: false })
  } catch (error) {
    await stopVoiceChat()
    const message = error instanceof Error ? error.message : String(error)
    useVoice.setState({
      starting: false,
      error: /Permission|NotAllowed/i.test(message) ? 'Microphone access was refused. Check Windows Settings → Privacy → Microphone.' : message,
    })
  }
}

export async function stopVoiceChat(): Promise<void> {
  processor?.disconnect()
  processor = null
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  await context?.close().catch(() => undefined)
  context = null
  window.speechSynthesis?.cancel()
  dictationListener = null
  useVoice.setState({ active: false, starting: false, level: 0, userSpeaking: false, amberSpeaking: false })
  await window.amber.voice.stop().catch(() => undefined)
}

const voiceReplies = new Set<string>()

onAmberEvent((event) => {
  switch (event.type) {
    case 'voice:transcript': {
      useVoice.setState({ lastTranscript: event.text })
      if (useVoice.getState().mode === 'dictate') {
        dictationListener?.(event.text)
        return
      }
      const store = useStore.getState()
      if (store.streaming) return // one request at a time; speak again once Amber has answered
      void store.send(event.text, 'voice').then(() => {
        const id = useStore.getState().streaming?.messageId
        if (id) voiceReplies.add(id)
      })
      break
    }
    case 'voice:speech': {
      useVoice.setState({ userSpeaking: event.speaking })
      const { settings } = useStore.getState()
      if (event.speaking && settings.voice.interruptBySpeaking && useVoice.getState().amberSpeaking) interrupt()
      break
    }
    case 'chat:done': {
      const message: ChatMessage = event.message
      const spoken = voiceReplies.delete(message.id) || message.via === 'voice'
      if (spoken && useStore.getState().settings.voice.speakReplies && message.content && !message.error) speak(message.content)
      break
    }
    default:
      break
  }
})
