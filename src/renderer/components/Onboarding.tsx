import { Check, Download, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { OllamaStatus, AmberEvent, VoiceStatus } from '@shared/types'
import { onAmberEvent, useStore } from '../store'
import { Emblem, errorText, formatBytes, Progress } from './ui'

type Step = 'welcome' | 'engine' | 'model' | 'voice' | 'done'
const STEPS: Step[] = ['welcome', 'engine', 'model', 'voice', 'done']
const FIRST_MODEL = 'qwen2.5:3b'

type Pull = Extract<AmberEvent, { type: 'models:pull' }>

/** First-run welcome: gets the AI engine, a model and (optionally) voice ready. Can be skipped. */
export function Onboarding() {
  const updateSettings = useStore((s) => s.updateSettings)
  const install = useStore((s) => s.installProgress)
  const hotkey = useStore((s) => s.settings.quick.hotkey)
  const [step, setStep] = useState<Step>('welcome')
  const [ollama, setOllama] = useState<OllamaStatus | null>(null)
  const [voice, setVoice] = useState<VoiceStatus | null>(null)
  const [pull, setPull] = useState<Pull | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = async (): Promise<void> => {
    setOllama(await window.amber.models.status().catch(() => null))
  }

  useEffect(() => {
    void refresh()
    void window.amber.voice.status().then(setVoice)
    return onAmberEvent((event) => {
      if (event.type === 'models:pull' && event.name === FIRST_MODEL) {
        setPull(event)
        if (event.done) void refresh()
      }
      if (event.type === 'voice:status') setVoice(event.status)
      if (event.type === 'ollama:install' && event.progress.phase === 'done') void refresh()
    })
  }, [])

  // Check again on each step: Ollama may have been started or installed in the meantime.
  useEffect(() => {
    if (step === 'engine' || step === 'model') void refresh()
  }, [step])

  const finish = (): void => void updateSettings({ onboarded: true })
  const next = (): void => setStep(STEPS[STEPS.indexOf(step) + 1] ?? 'done')
  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
      await refresh()
    }
  }

  const installing = install && ['resolving', 'downloading', 'verifying', 'installing', 'starting'].includes(install.phase)
  const hasModel = Boolean(ollama?.models.length)

  return (
    <div className="onboarding" role="dialog" aria-label="Welcome to Amber">
      <div className="onboarding-card">
        <div className="onboarding-steps" aria-hidden>
          {STEPS.map((s) => (
            <span key={s} className={`step-dot${STEPS.indexOf(s) <= STEPS.indexOf(step) ? ' on' : ''}`} />
          ))}
        </div>

        {step === 'welcome' && (
          <>
            <Emblem size={56} />
            <h1>Welcome to Amber</h1>
            <p className="muted">
              Amber is an AI assistant that runs on this computer, so your chats stay private and it works offline. Setting it up takes a few minutes and a couple
              of downloads.
            </p>
            <div className="row onboarding-actions">
              <button type="button" className="btn primary" onClick={next}>
                Get started
              </button>
              <button type="button" className="btn ghost" onClick={finish}>
                Skip setup
              </button>
            </div>
          </>
        )}

        {step === 'engine' && (
          <>
            <h1>The AI engine</h1>
            <p className="muted">Amber uses Ollama, a free program, to run AI models on this computer.</p>
            {!ollama ? (
              <p className="muted">Checking…</p>
            ) : ollama.running ? (
              <p className="onboarding-ok">
                <Check aria-hidden /> Ollama is installed and running.
              </p>
            ) : ollama.installed ? (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void act(() => window.amber.models.start())}>
                <Power aria-hidden /> {busy ? 'Starting…' : 'Start Ollama'}
              </button>
            ) : installing ? (
              <div className="stack" style={{ width: '100%' }}>
                <p className="muted small">{install?.message}</p>
                {install?.phase === 'downloading' && install.totalBytes ? (
                  <>
                    <Progress value={install.receivedBytes / install.totalBytes} />
                    <p className="muted small">
                      {formatBytes(install.receivedBytes)} of {formatBytes(install.totalBytes)}
                    </p>
                  </>
                ) : null}
                <button type="button" className="btn ghost" onClick={() => void window.amber.setup.cancelInstall()}>
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <p className="small muted">
                  Amber downloads the official installer from Ollama's GitHub page (about 1 GB), checks it is genuine, and opens it. Click through its steps; no
                  administrator rights are needed.
                </p>
                <button type="button" className="btn primary" onClick={() => void act(() => window.amber.setup.installOllama())}>
                  <Download aria-hidden /> Install Ollama
                </button>
                {install && ['failed', 'cancelled'].includes(install.phase) && <p className="small" style={{ color: 'var(--danger)' }}>{install.message}</p>}
              </>
            )}
            <div className="row onboarding-actions">
              <button type="button" className="btn primary" disabled={!ollama?.running} onClick={next}>
                Next
              </button>
              <button type="button" className="btn ghost" onClick={next}>
                Do this later
              </button>
            </div>
          </>
        )}

        {step === 'model' && (
          <>
            <h1>A first model</h1>
            {hasModel ? (
              <p className="onboarding-ok">
                <Check aria-hidden /> You already have {ollama!.models.map((m) => m.name).join(', ')}.
              </p>
            ) : pull && !pull.done ? (
              <div className="stack" style={{ width: '100%' }}>
                <p className="muted small">Downloading {FIRST_MODEL}…</p>
                <Progress value={pull.total && pull.completed ? pull.completed / pull.total : 0} />
                {pull.total ? (
                  <p className="muted small">
                    {formatBytes(pull.completed)} of {formatBytes(pull.total)}
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                <p className="muted">
                  {FIRST_MODEL} is a small, quick model that runs well on most laptops. It is a 1.9 GB download. You can add others later in Settings › AI models.
                </p>
                <button type="button" className="btn primary" disabled={!ollama?.running} onClick={() => void act(() => window.amber.models.pull(FIRST_MODEL))}>
                  <Download aria-hidden /> Download {FIRST_MODEL}
                </button>
                {!ollama?.running && <p className="muted small">Start Ollama first (previous step).</p>}
                {pull?.error && <p className="small" style={{ color: 'var(--danger)' }}>{pull.error}</p>}
              </>
            )}
            <div className="row onboarding-actions">
              <button type="button" className="btn primary" disabled={!hasModel} onClick={next}>
                Next
              </button>
              <button type="button" className="btn ghost" onClick={next}>
                Do this later
              </button>
            </div>
          </>
        )}

        {step === 'voice' && (
          <>
            <h1>Voice (optional)</h1>
            <p className="muted">Talk to Amber and hear it answer, or dictate instead of typing. Speech is understood on this computer.</p>
            {voice?.engineInstalled ? (
              <p className="onboarding-ok">
                <Check aria-hidden /> Voice is ready.
              </p>
            ) : voice?.installing ? (
              <p className="muted small">{voice.installProgress ?? 'Downloading…'}</p>
            ) : (
              <button type="button" className="btn" onClick={() => void act(() => window.amber.voice.install())}>
                <Download aria-hidden /> Download voice (about 185 MB)
              </button>
            )}
            <div className="row onboarding-actions">
              <button type="button" className="btn primary" onClick={next}>
                {voice?.engineInstalled ? 'Next' : 'Skip for now'}
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <>
            <Emblem size={48} />
            <h1>You're ready</h1>
            <ul className="onboarding-tips muted">
              <li>Press the + in the message box to attach documents or search the web.</li>
              <li>The microphone types what you say; the sound-wave button starts a spoken conversation.</li>
              {hotkey !== 'off' && <li>Press {hotkey.replace(/\+/g, ' + ')} in any app to open quick chat.</li>}
              <li>Settings › Help has step-by-step guides.</li>
            </ul>
            <div className="row onboarding-actions">
              <button type="button" className="btn primary" onClick={finish}>
                Start chatting
              </button>
            </div>
          </>
        )}
        {error && <p className="small" style={{ color: 'var(--danger)' }}>{error}</p>}
      </div>
    </div>
  )
}
