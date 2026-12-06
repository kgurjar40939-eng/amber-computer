import { ChevronDown, Download, Gauge, Power, Trash, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AiMode, CatalogEntry, CloudModel, CloudProviderId, HardwareInfo, ModelDetails, OllamaStatus, ProviderInfo, AmberEvent } from '@shared/types'
import { errorText, formatBytes, Notice, PageHead, Progress, Setting, Switch } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

type PullState = Extract<AmberEvent, { type: 'models:pull' }>

const FIT: Record<CatalogEntry['fit'], { text: string; cls: string }> = {
  good: { text: 'Runs well here', cls: 'good' },
  slower: { text: 'Slower here', cls: 'warn' },
  'not-recommended': { text: 'Too big for this laptop', cls: 'bad' },
}

const CONTEXT = [
  { value: 4096, label: 'Short' },
  { value: 8192, label: 'Standard' },
  { value: 16384, label: 'Long' },
  { value: 32768, label: 'Very long' },
]

const MODES: { id: AiMode; label: string; hint: string }[] = [
  { id: 'local', label: 'Never', hint: 'Everything stays on this computer and works offline.' },
  { id: 'hybrid', label: 'When available', hint: 'Online AI answers first. If it is unavailable or its free limit runs out, this computer answers instead.' },
  { id: 'cloud', label: 'Always', hint: 'Only online AI answers. If it is unavailable, Amber tells you instead of answering.' },
]

function costTag(p: ProviderInfo, zeroCost: boolean): { text: string; cls: string } {
  if (p.state.flag === 'exhausted') return { text: 'Free limit used up', cls: 'warn' }
  if (p.state.flag === 'paid-required') return { text: 'Needs payment', cls: 'bad' }
  if (p.state.flag === 'error') return { text: 'Problem', cls: 'warn' }
  if (p.cost === 'free-confirmed') return { text: 'Free', cls: 'good' }
  if (p.cost === 'paid') return { text: zeroCost ? 'Paid, not used' : 'Paid', cls: zeroCost ? '' : 'warn' }
  return { text: zeroCost ? 'Blocked until confirmed free' : 'Cost unknown', cls: '' }
}

// ---------------------------------------------------------------- one online service

function OnlineService({ info, onChange }: { info: ProviderInfo; onChange(list: ProviderInfo[]): void }) {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const [key, setKey] = useState('')
  const [models, setModels] = useState<CloudModel[]>([])
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const patch = async (p: { enabled?: boolean; freeConfirmed?: boolean; model?: string }): Promise<void> => {
    await updateSettings({ providers: { [info.id]: p } })
    onChange(await window.amber.providers.list())
  }
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      await fn()
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  const tag = info.hasKey ? costTag(info, settings.ai.zeroCost) : { text: 'Not set up', cls: '' }

  return (
    <details className="service">
      <summary>
        <span className="grow">
          <strong>{info.name}</strong>
          {settings.ai.cloudProvider === info.id && <span className="tag good" style={{ marginLeft: 8 }}>In use</span>}
        </span>
        <span className={`tag ${tag.cls}`}>{tag.text}</span>
        <ChevronDown aria-hidden className="chev" />
      </summary>
      <div className="service-body">
        <p className="muted small">{info.costNote}</p>
        {info.state.flag !== 'ok' && info.state.detail && (
          <Notice kind="warn">
            {info.state.detail}
            {info.state.resetAt ? ` Amber tries again after ${new Date(info.state.resetAt).toLocaleString('en-GB')}.` : ''}
          </Notice>
        )}
        <div className="row">
          <input
            className="input grow"
            type="password"
            autoComplete="off"
            placeholder={info.hasKey ? 'Key saved, encrypted by Windows' : 'Paste your API key'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label={`${info.name} API key`}
          />
          <button
            type="button"
            className="btn"
            disabled={busy || !key.trim()}
            onClick={() =>
              void run(async () => {
                onChange(await window.amber.providers.setKey(info.id, key.trim()))
                setKey('')
                setMessage({ ok: true, text: 'Key saved.' })
              })
            }
          >
            Save key
          </button>
        </div>
        {info.hasKey && (
          <>
            <Setting title="Use this service">
              <Switch checked={info.enabled} label={`Use ${info.name}`} onChange={(v) => void patch({ enabled: v })} />
            </Setting>
            {info.needsFreeConfirmation && (
              <Setting
                title="My account is on the free plan"
                hint={info.id === 'gemini' ? 'Your Google AI Studio project has no billing account. Google may use free-tier conversations to improve its products.' : 'You have not upgraded to a paid plan.'}
              >
                <Switch checked={info.freeConfirmed} label={`${info.name} account is free`} onChange={(v) => void patch({ freeConfirmed: v })} />
              </Setting>
            )}
            <div className="row">
              <label className="field grow">
                <span>Model</span>
                {models.length ? (
                  <select className="select" value={info.model} onChange={(e) => void patch({ model: e.target.value })}>
                    {!models.some((m) => m.id === info.model) && <option value={info.model}>{info.model}</option>}
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                        {m.free ? ' (free)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input className="input" defaultValue={info.model} onBlur={(e) => e.target.value.trim() && void patch({ model: e.target.value.trim() })} aria-label={`${info.name} model`} />
                )}
              </label>
              <button
                type="button"
                className="btn"
                style={{ alignSelf: 'flex-end' }}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const list = await window.amber.providers.models(info.id)
                    setModels(list)
                    setMessage({ ok: true, text: `${list.length} models available${info.id === 'openrouter' ? `, ${list.filter((m) => m.free).length} of them free` : ''}.` })
                    onChange(await window.amber.providers.list())
                  })
                }
              >
                Show models
              </button>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const r = await window.amber.providers.test(info.id)
                    setMessage({ ok: r.ok, text: r.detail })
                    onChange(await window.amber.providers.list())
                  })
                }
              >
                Test connection
              </button>
              <button type="button" className="btn ghost danger" disabled={busy} onClick={() => void run(async () => onChange(await window.amber.providers.setKey(info.id, null)))}>
                Remove key
              </button>
            </div>
          </>
        )}
        {message && <Notice kind={message.ok ? 'ok' : 'error'}>{message.text}</Notice>}
      </div>
    </details>
  )
}

// ---------------------------------------------------------------- the tab

export function AiScreen() {
  const settings = useStore((s) => s.settings)
  const screen = useStore((s) => s.screen)
  const updateSettings = useStore((s) => s.updateSettings)
  const [ollama, setOllama] = useState<OllamaStatus | null>(null)
  const [hardware, setHardware] = useState<HardwareInfo | null>(null)
  const [catalog, setCatalog] = useState<CatalogEntry[]>([])
  const [pulls, setPulls] = useState<Record<string, PullState>>({})
  const [details, setDetails] = useState<ModelDetails | null>(null)
  const [speed, setSpeed] = useState<Record<string, string>>({})
  const [custom, setCustom] = useState('')
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const online = useRef<HTMLElement>(null)

  const refresh = async (): Promise<void> => {
    try {
      setOllama(await window.amber.models.status())
    } catch (e) {
      setError(errorText(e))
    }
  }

  useEffect(() => {
    void refresh()
    void window.amber.system.hardware().then(setHardware)
    void window.amber.models.catalog().then(setCatalog)
    return onAmberEvent((event) => {
      if (event.type !== 'models:pull') return
      setPulls((p) => ({ ...p, [event.name]: event }))
      if (event.done) {
        void refresh()
        if (!event.error) setTimeout(() => setPulls((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== event.name))), 3000)
      }
    })
  }, [])

  useEffect(() => {
    void window.amber.providers.list().then(setProviders)
  }, [settings.ai.zeroCost])

  useEffect(() => {
    if (screen === 'providers') online.current?.scrollIntoView({ block: 'start' })
  }, [screen])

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

  const pull = (name: string): void => {
    const clean = name.trim()
    if (!clean) return
    setPulls((p) => ({ ...p, [clean]: { type: 'models:pull', name: clean, status: 'starting', completed: null, total: null, done: false, error: null } }))
    void window.amber.models.pull(clean).catch((e) => setError(errorText(e)))
  }

  const benchmark = async (name: string): Promise<void> => {
    setSpeed((s) => ({ ...s, [name]: 'Measuring…' }))
    try {
      const tps = await window.amber.models.benchmark(name)
      // A token is roughly three quarters of an English word.
      setSpeed((s) => ({ ...s, [name]: `About ${Math.max(1, Math.round(tps * 0.75))} words a second` }))
    } catch (e) {
      setSpeed((s) => ({ ...s, [name]: errorText(e) }))
    }
  }

  const setZeroCost = (on: boolean): void => {
    if (!on && !window.confirm('Allow paid AI services? DeepSeek, OpenAI and Anthropic can then be used, and they may charge your account.')) return
    void updateSettings({ ai: { zeroCost: on } })
  }

  const installed = new Set(ollama?.models.map((m) => m.name))
  const activePulls = Object.values(pulls)
  const ready = providers.filter((p) => p.hasKey)

  return (
    <div className="page">
      <PageHead title="AI models" hint="Amber answers with an AI model that runs on this computer. You can also add free online AI." />
      {error && <Notice kind="error">{error}</Notice>}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>On this computer</h2>
            <p className="small">
              {!ollama ? (
                'Checking…'
              ) : ollama.running ? (
                <>
                  <span className="dot on" /> Ollama is running (version {ollama.version}).
                </>
              ) : ollama.installed ? (
                <>
                  <span className="dot" /> Ollama is installed but not running.
                </>
              ) : (
                <>
                  <span className="dot" /> Ollama is not installed. It runs the AI on this computer: get it from ollama.com, then come back here.
                </>
              )}
            </p>
          </div>
          {ollama?.installed && !ollama.running && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void act(() => window.amber.models.start())}>
              <Power aria-hidden /> Start Ollama
            </button>
          )}
          {ollama?.running && ollama.startedByAmber && (
            <button type="button" className="btn" disabled={busy} onClick={() => void act(() => window.amber.models.stop())}>
              <Power aria-hidden /> Stop Ollama
            </button>
          )}
        </div>

        <Setting title="Model Amber uses" hint="Smaller models answer faster; larger ones are more capable but slower on this laptop.">
          <select
            className="select"
            style={{ width: 220 }}
            value={settings.ai.localModel}
            onChange={(e) => void updateSettings({ ai: { localModel: e.target.value } })}
            aria-label="Model Amber uses"
          >
            {!installed.has(settings.ai.localModel) && <option value={settings.ai.localModel}>{settings.ai.localModel} (not downloaded)</option>}
            {ollama?.models.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
        </Setting>
        <Setting title="Show reasoning" hint="Some models (such as qwen3 or deepseek-r1) can think before answering. On: you can read their reasoning. Off: they answer straight away, which is faster.">
          <Switch checked={settings.ai.thinking === 'on'} label="Show reasoning" onChange={(v) => void updateSettings({ ai: { thinking: v ? 'on' : 'off' } })} />
        </Setting>
        <Setting title="Conversation memory" hint="How much of a long conversation the model keeps in mind. Longer is slower on this laptop.">
          <div className="segmented" role="group" aria-label="Conversation memory">
            {CONTEXT.map((c) => (
              <button key={c.value} type="button" aria-pressed={settings.ai.numCtx === c.value} onClick={() => void updateSettings({ ai: { numCtx: c.value } })}>
                {c.label}
              </button>
            ))}
          </div>
        </Setting>

        {ollama?.running && ollama.models.length > 0 && (
          <>
            <h3 style={{ marginTop: 8 }}>Downloaded models</h3>
            <table className="table">
              <tbody>
                {ollama.models.map((m) => (
                  <tr key={m.name}>
                    <td>
                      <button
                        type="button"
                        className="btn ghost"
                        style={{ padding: 0, height: 'auto', color: 'var(--text)' }}
                        title="Show details"
                        onClick={() => void window.amber.models.details(m.name).then(setDetails)}
                      >
                        <strong>{m.name}</strong>
                      </button>
                      {settings.ai.localModel === m.name && <span className="tag good" style={{ marginLeft: 8 }}>In use</span>}
                    </td>
                    <td className="muted small">{formatBytes(m.sizeBytes)}</td>
                    <td className="muted small">{speed[m.name] ?? ''}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 2 }}>
                        <button type="button" className="btn ghost icon" title="Measure speed" aria-label={`Measure speed of ${m.name}`} onClick={() => void benchmark(m.name)}>
                          <Gauge aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="btn ghost icon danger"
                          aria-label={`Delete ${m.name}`}
                          title="Delete from this computer"
                          onClick={() => {
                            if (window.confirm(`Delete ${m.name} (${formatBytes(m.sizeBytes)}) from this computer?`)) void act(() => window.amber.models.remove(m.name))
                          }}
                        >
                          <Trash aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {details && (
              <Notice>
                <strong>{details.name}</strong>: {details.parameters ?? '?'} parameters, {details.family ?? 'unknown family'}, remembers up to{' '}
                {details.contextLength ? `${Math.round(details.contextLength / 1024)}K tokens` : 'an unknown length'}
                {details.capabilities.length ? `, can do: ${details.capabilities.join(', ')}` : ''}.{details.license && ` Licence: ${details.license}.`}{' '}
                <button type="button" className="btn ghost" style={{ height: 'auto', padding: 0 }} onClick={() => setDetails(null)}>
                  Close
                </button>
              </Notice>
            )}
          </>
        )}

        {activePulls.length > 0 && (
          <div className="stack">
            {activePulls.map((p) => (
              <div key={p.name} className="stack">
                <div className="row spread">
                  <strong>Downloading {p.name}</strong>
                  <span className="muted small">
                    {p.error ? p.error : p.done ? 'Done' : p.total ? `${formatBytes(p.completed)} of ${formatBytes(p.total)}` : 'Starting…'}
                  </span>
                  {!p.done && (
                    <button type="button" className="btn ghost icon" aria-label={`Cancel ${p.name}`} onClick={() => void window.amber.models.cancelPull(p.name)}>
                      <X aria-hidden />
                    </button>
                  )}
                </div>
                <Progress value={p.done ? 1 : p.total && p.completed ? p.completed / p.total : 0} />
              </div>
            ))}
          </div>
        )}

        <details className="more">
          <summary>Download more models</summary>
          <table className="table">
            <tbody>
              {catalog.map((c) => (
                <tr key={c.name}>
                  <td>
                    <strong>{c.name}</strong>
                    <div className="muted small">{c.note}</div>
                  </td>
                  <td className="muted small">{formatBytes(c.downloadBytes)}</td>
                  <td>
                    <span className={`tag ${FIT[c.fit].cls}`}>{FIT[c.fit].text}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {installed.has(c.name) || installed.has(`${c.name}:latest`) ? (
                      <span className="muted small">Downloaded</span>
                    ) : (
                      <button type="button" className="btn" disabled={!ollama?.running || Boolean(pulls[c.name] && !pulls[c.name].done)} onClick={() => pull(c.name)}>
                        <Download aria-hidden /> Download
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="input grow" placeholder="Any other model from ollama.com/library, e.g. llama3.2:1b" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Model name" />
            <button type="button" className="btn" disabled={!ollama?.running || !custom.trim()} onClick={() => pull(custom)}>
              <Download aria-hidden /> Download
            </button>
          </div>
          {hardware && (
            <p className="muted small" style={{ marginTop: 8 }}>
              This laptop: {hardware.cpu}, {formatBytes(hardware.ramTotalBytes)} memory ({formatBytes(hardware.ramFreeBytes)} free), {hardware.gpu ?? 'no separate graphics card'}.{' '}
              {formatBytes(hardware.diskFreeBytes)} of disk space free.
            </p>
          )}
        </details>
      </section>

      <section className="card" ref={online}>
        <div className="card-head">
          <div>
            <h2>Online AI</h2>
            <p className="small">Optional. Free online services can answer bigger questions faster. Your voice never goes online.</p>
          </div>
        </div>
        <Setting title="Use online AI" hint={MODES.find((m) => m.id === settings.ai.mode)?.hint}>
          <div className="segmented" role="group" aria-label="Use online AI">
            {MODES.map((m) => (
              <button key={m.id} type="button" aria-pressed={settings.ai.mode === m.id} onClick={() => void updateSettings({ ai: { mode: m.id } })}>
                {m.label}
              </button>
            ))}
          </div>
        </Setting>
        <Setting title="Free AI only" hint="Amber never uses an online service that could charge you. This also applies to Hermes.">
          <Switch checked={settings.ai.zeroCost} label="Free AI only" onChange={setZeroCost} />
        </Setting>
        <Setting title="Service to use" hint={ready.length ? 'Set up a service below, then choose it here.' : 'Set up a service below first.'}>
          <select
            className="select"
            style={{ width: 220 }}
            value={settings.ai.cloudProvider ?? ''}
            onChange={(e) => void updateSettings({ ai: { cloudProvider: (e.target.value || null) as CloudProviderId | null } })}
            aria-label="Online service to use"
          >
            <option value="">None</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Setting>
        <Setting title="Share notes, files and pictures with online AI" hint="Off: your Obsidian notes, attached files and pictures are only read by the model on this computer.">
          <Switch checked={settings.ai.allowCloudForPrivate} label="Share notes, files and pictures with online AI" onChange={(v) => void updateSettings({ ai: { allowCloudForPrivate: v } })} />
        </Setting>
        <h3 style={{ marginTop: 8 }}>Services</h3>
        <p className="muted small" style={{ marginTop: -4 }}>
          OpenRouter, Gemini and Groq have free plans. Each needs a free account and an API key.{' '}
          <button type="button" className="inline-link" onClick={() => useStore.getState().setScreen('help')}>
            How to get a key
          </button>
        </p>
        <div className="services-list">
          {providers.map((p) => (
            <OnlineService key={p.id} info={p} onChange={setProviders} />
          ))}
        </div>
      </section>

      <WebSearchSettings />
    </div>
  )
}

function WebSearchSettings() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const [hasKey, setHasKey] = useState(false)
  const [key, setKey] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    void window.amber.web.hasKey().then(setHasKey)
  }, [])

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Web search</h2>
          <p className="small">Turn it on for a chat with + › Search the web. Your question is sent to the search service; the answer cites the pages it used.</p>
        </div>
      </div>
      <Setting title="Search service" hint={settings.web.provider === 'tavily' ? 'Tavily gives the most reliable results. The free plan allows 1,000 searches a month.' : 'DuckDuckGo needs no account. If it ever refuses, Amber searches Wikipedia instead.'}>
        <div className="segmented" role="group" aria-label="Search service">
          <button type="button" aria-pressed={settings.web.provider === 'duckduckgo'} onClick={() => void updateSettings({ web: { provider: 'duckduckgo' } })}>
            DuckDuckGo
          </button>
          <button type="button" aria-pressed={settings.web.provider === 'tavily'} onClick={() => void updateSettings({ web: { provider: 'tavily' } })}>
            Tavily
          </button>
        </div>
      </Setting>
      {settings.web.provider === 'tavily' && (
        <div className="row">
          <input
            className="input grow"
            type="password"
            autoComplete="off"
            placeholder={hasKey ? 'Key saved, encrypted by Windows' : 'Paste your Tavily API key'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="Tavily API key"
          />
          <button
            type="button"
            className="btn"
            disabled={!key.trim()}
            onClick={() =>
              void window.amber.web.setKey(key.trim()).then((ok) => {
                setHasKey(ok)
                setKey('')
                setMessage('Key saved.')
              })
            }
          >
            Save key
          </button>
          {hasKey && (
            <button type="button" className="btn ghost danger" onClick={() => void window.amber.web.setKey(null).then(setHasKey)}>
              Remove key
            </button>
          )}
          <button type="button" className="inline-link" onClick={() => useStore.getState().setScreen('help')}>
            How to get a key
          </button>
        </div>
      )}
      {message && <p className="muted small">{message}</p>}
    </section>
  )
}
