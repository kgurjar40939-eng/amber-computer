import { Copy, MessageSquare, Power, Siren } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { HermesCommand, HermesMemory, HermesStatus } from '@shared/types'
import { Card, errorText, Notice, PageHead, Setting, Switch } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

export function HermesScreen() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const setScreen = useStore((s) => s.setScreen)
  const setTarget = useStore((s) => s.setTarget)
  const newConversation = useStore((s) => s.newConversation)
  const [status, setStatus] = useState<HermesStatus | null>(null)
  const [memory, setMemory] = useState<HermesMemory | null>(null)
  const [output, setOutput] = useState<{ command: string; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.amber.hermes.status().then(setStatus).catch((e) => setError(errorText(e)))
    return onAmberEvent((event) => {
      if (event.type === 'hermes:status') setStatus(event.status)
    })
  }, [])

  const act = async (label: string, fn: () => Promise<void>): Promise<void> => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const runCommand = (command: HermesCommand): Promise<void> =>
    act(command, async () => setOutput({ command, text: await window.amber.hermes.run(command) }))

  const chat = (): void => {
    newConversation()
    setTarget('hermes')
    setScreen('chat')
  }

  if (!status) return <div className="page"><p className="muted">Checking for Hermes…</p></div>

  return (
    <div className="page">
      <PageHead
        title="Hermes"
        hint="An open-source agent by Nous Research that can browse the web, run tools and skills, and do scheduled jobs. It uses the same free-only rules as Amber."
        actions={
          status.running && (
            <button type="button" className="btn primary" onClick={chat}>
              <MessageSquare aria-hidden /> Chat with Hermes
            </button>
          )
        }
      />
      {error && <Notice kind="error">{error}</Notice>}

      {!status.installed ? (
        <Card title="Not installed yet" hint="Copy this command, paste it into PowerShell and press Enter. When it finishes, press Check again.">
          <pre className="code-block selectable">{status.installCommand}</pre>
          <div className="row">
            <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(status.installCommand)}>
              <Copy aria-hidden /> Copy command
            </button>
            <button type="button" className="btn" onClick={() => void act('check', async () => setStatus(await window.amber.hermes.status()))}>
              Check again
            </button>
          </div>
          <p className="muted small">
            The download is over 1 GB. Hermes works best with a free online model (Settings › AI models); the small models on this laptop are slow at agent work.
          </p>
        </Card>
      ) : (
        <Card
          title={status.running ? 'Running' : 'Stopped'}
          hint={status.version ?? 'Installed'}
          actions={
            status.running ? (
              <>
                <button type="button" className="btn" disabled={busy !== null} onClick={() => void act('stop', async () => setStatus(await window.amber.hermes.stop()))}>
                  <Power aria-hidden /> Stop
                </button>
                <button type="button" className="btn danger" onClick={() => void act('emergency', async () => setStatus(await window.amber.hermes.emergencyStop()))}>
                  <Siren aria-hidden /> Emergency stop
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" disabled={busy !== null} onClick={() => void act('start', async () => setStatus(await window.amber.hermes.start()))}>
                <Power aria-hidden /> {busy === 'start' ? 'Starting… (up to a minute)' : 'Start'}
              </button>
            )
          }
        >
          {status.error && <Notice kind="error">{status.error}</Notice>}
          <Setting title="Keep Hermes separate" hint="Hermes keeps its data inside Amber's folder, so a Hermes setup you use on your own is left alone. Applies the next time it starts.">
            <Switch checked={settings.hermes.isolatedHome} label="Keep Hermes separate" onChange={(v) => void updateSettings({ hermes: { isolatedHome: v } })} />
          </Setting>
          <details className="more">
            <summary>Technical details</summary>
            <dl className="facts">
              <dt>Program</dt>
              <dd>{status.executable}</dd>
              <dt>Data folder</dt>
              <dd>{status.home}</dd>
              <dt>Hermes API</dt>
              <dd>{status.apiUrl}</dd>
              <dt>Model requests</dt>
              <dd>{status.gatewayUrl ? `Through Amber at ${status.gatewayUrl}` : 'Through Amber, once Hermes is running'}</dd>
            </dl>
            <p>
              Amber starts Hermes with <code>hermes gateway run</code> on port {settings.hermes.port}. This has been tested with a stand-in, not yet with a real Hermes
              install. If Start says the API did not answer, press Doctor below and check its output.
            </p>
          </details>
        </Card>
      )}

      {status.installed && (
        <>
          <Card
            title="Hermes memory"
            hint="Hermes remembers things separately from Amber, in two small files."
            actions={
              <>
                <button type="button" className="btn" onClick={() => void act('memory', async () => setMemory(await window.amber.hermes.memory()))}>
                  Show
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    if (window.confirm('Empty Hermes’s MEMORY.md and USER.md? This cannot be undone.')) void act('clear', async () => setMemory(await window.amber.hermes.clearMemory()))
                  }}
                >
                  Clear
                </button>
              </>
            }
          >
            {memory && (
              <div className="grid-2">
                <div className="stack">
                  <h3>MEMORY.md</h3>
                  <pre className="code-block">{memory.memory || '(empty)'}</pre>
                </div>
                <div className="stack">
                  <h3>USER.md</h3>
                  <pre className="code-block">{memory.user || '(empty)'}</pre>
                </div>
              </div>
            )}
          </Card>

          <Card title="Skills, schedules and health" hint="See what Hermes has installed and scheduled. To add skills or schedules, use the hermes command in PowerShell.">
            <div className="row">
              {(['skills', 'cron', 'doctor', 'version'] as HermesCommand[]).map((c) => (
                <button key={c} type="button" className="btn" disabled={busy !== null} onClick={() => void runCommand(c)}>
                  {{ skills: 'Installed skills', cron: 'Scheduled jobs', doctor: 'Doctor', version: 'Version' }[c]}
                </button>
              ))}
            </div>
            {busy && ['skills', 'cron', 'doctor', 'version'].includes(busy) && <p className="muted small">Running…</p>}
            {output && <pre className="code-block selectable">{output.text}</pre>}
          </Card>
        </>
      )}
    </div>
  )
}
