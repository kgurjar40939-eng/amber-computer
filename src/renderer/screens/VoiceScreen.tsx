import { Download, Mic, MicOff, Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { VoiceLanguage, VoiceStatus } from '@shared/types'
import { Card, errorText, formatBytes, Notice, PageHead, Setting, Switch } from '../components/ui'
import { onAmberEvent, useStore } from '../store'
import { availableVoices, speak, startVoiceChat, stopVoiceChat, useVoice } from '../voice'

export function VoiceScreen() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const voiceUi = useVoice()
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(availableVoices())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.amber.voice.status().then(setStatus)
    const update = (): void => setVoices(availableVoices())
    window.speechSynthesis?.addEventListener('voiceschanged', update)
    const off = onAmberEvent((event) => {
      if (event.type === 'voice:status') setStatus(event.status)
    })
    return () => {
      window.speechSynthesis?.removeEventListener('voiceschanged', update)
      off()
    }
  }, [])

  const install = async (): Promise<void> => {
    if (!status) return
    const total = status.packs.filter((p) => !p.installed).reduce((n, p) => n + p.sizeBytes, 0)
    const licences = status.packs.map((p) => `• ${p.name}: ${p.license}`).join('\n')
    if (!window.confirm(`Download the voice engine and models (${formatBytes(total)})?\n\nLicences:\n${licences}\n\nFiles come from the npm registry, GitHub and Hugging Face and are stored in Amber's data folder.`)) return
    setError(null)
    try {
      setStatus(await window.amber.voice.install())
    } catch (e) {
      setError(errorText(e))
    }
  }

  const hindiVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'))

  return (
    <div className="page">
      <PageHead title="Voice" hint="In any chat, the sound-wave button starts a spoken conversation and the microphone types what you say. Speech is understood on this computer and never recorded." />
      {error && <Notice kind="error">{error}</Notice>}

      <Card
        title="Speech recognition"
        hint="A one-time download (about 185 MB) that lets Amber understand what you say. It runs on this computer."
        actions={
          status && !status.engineInstalled && (
            <button type="button" className="btn primary" disabled={status.installing} onClick={() => void install()}>
              <Download aria-hidden /> {status.installing ? 'Downloading…' : 'Download'}
            </button>
          )
        }
      >
        {status?.installProgress && <Notice>{status.installProgress}</Notice>}
        {status?.error && <Notice kind="error">{status.error}</Notice>}
        <table className="table">
          <tbody>
            {status?.packs.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <div className="muted small">{p.license}</div>
                </td>
                <td>{formatBytes(p.sizeBytes)}</td>
                <td style={{ textAlign: 'right' }}>
                  <span className={`tag ${p.installed ? 'good' : ''}`}>{p.installed ? 'Installed' : 'Not downloaded'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card
        title="Voice chat"
        hint="Test it here, or use the sound-wave button in any chat. Pause when you finish a sentence and Amber sends it."
        actions={
          <button
            type="button"
            className={`btn${voiceUi.active ? '' : ' primary'}`}
            disabled={!status?.engineInstalled || voiceUi.starting}
            onClick={() => void (voiceUi.active ? stopVoiceChat() : startVoiceChat())}
          >
            {voiceUi.active ? <MicOff aria-hidden /> : <Mic aria-hidden />} {voiceUi.active ? 'Stop' : voiceUi.starting ? 'Starting…' : 'Start'}
          </button>
        }
      >
        {voiceUi.active && (
          <div className="row">
            <span className="level" style={{ width: 160 }} aria-label="Microphone level">
              <div style={{ width: `${voiceUi.level * 100}%` }} />
            </span>
            <span className="muted small">{voiceUi.userSpeaking ? 'Hearing you…' : voiceUi.amberSpeaking ? 'Amber is speaking' : 'Waiting for speech'}</span>
          </div>
        )}
        {voiceUi.lastTranscript && (
          <p className="selectable">
            Last heard: <strong>“{voiceUi.lastTranscript}”</strong>
          </p>
        )}
        {voiceUi.error && <Notice kind="error">{voiceUi.error}</Notice>}
        <Setting title="Language" hint="English is the most accurate. Hindi works, but makes more mistakes.">
          <select
            className="select"
            style={{ width: 'auto' }}
            value={settings.voice.language}
            onChange={(e) => void updateSettings({ voice: { language: e.target.value as VoiceLanguage } })}
            aria-label="Recognition language"
          >
            <option value="auto">Detect automatically</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
          </select>
        </Setting>
        <Setting title="Let me interrupt by speaking" hint="Start talking and Amber stops speaking. Best with headphones, so Amber does not hear itself.">
          <Switch checked={settings.voice.interruptBySpeaking} label="Let me interrupt by speaking" onChange={(v) => void updateSettings({ voice: { interruptBySpeaking: v } })} />
        </Setting>
      </Card>

      <Card title="Spoken replies" hint="Amber speaks with the voices built into Windows.">
        <Setting title="Read replies aloud in voice chat">
          <Switch checked={settings.voice.speakReplies} label="Read replies aloud in voice chat" onChange={(v) => void updateSettings({ voice: { speakReplies: v } })} />
        </Setting>
        <Setting title="Voice" hint={`${voices.length} Windows voices found${hindiVoices.length ? `, ${hindiVoices.length} Hindi` : ', none Hindi (add a Hindi speech pack in Windows Settings → Time & language → Speech)'}.`}>
          <select
            className="select"
            style={{ width: 260 }}
            value={settings.voice.ttsVoice}
            onChange={(e) => void updateSettings({ voice: { ttsVoice: e.target.value } })}
            aria-label="Speaking voice"
          >
            <option value="">Automatic (matches the language)</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </Setting>
        <Setting title="Speed">
          <input type="range" min={0.5} max={2} step={0.1} value={settings.voice.rate} onChange={(e) => void updateSettings({ voice: { rate: Number(e.target.value) } })} aria-label="Speaking speed" />
        </Setting>
        <Setting title="Volume">
          <input type="range" min={0} max={1} step={0.05} value={settings.voice.volume} onChange={(e) => void updateSettings({ voice: { volume: Number(e.target.value) } })} aria-label="Speaking volume" />
        </Setting>
        <div>
          <button type="button" className="btn" onClick={() => speak(settings.voice.language === 'hi' ? 'नमस्ते, मैं रोनो हूँ।' : 'Hello, I am Amber. This is how I sound.')}>
            <Volume2 aria-hidden /> Test voice
          </button>
        </div>
      </Card>
    </div>
  )
}
