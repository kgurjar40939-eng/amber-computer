import { Bell, FilePlus, FolderOpen, Globe, Play, Siren, Terminal } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { ActivityEntry, AutomationStep, StepResult } from '@shared/types'
import { Card, errorText, Notice, PageHead, Setting, Switch } from '../components/ui'
import { useStore } from '../store'

const ICONS: Record<AutomationStep['type'], ReactNode> = {
  run_command: <Terminal aria-hidden />,
  open_url: <Globe aria-hidden />,
  open_path: <FolderOpen aria-hidden />,
  write_file: <FilePlus aria-hidden />,
  notify: <Bell aria-hidden />,
}

const LABELS: Record<AutomationStep['type'], string> = {
  run_command: 'Run a PowerShell command',
  open_url: 'Open a web page',
  open_path: 'Open a file or folder',
  write_file: 'Create a new file',
  notify: 'Show a notification',
}

function StepCard({ step, onChange }: { step: AutomationStep; onChange(step: AutomationStep): void }) {
  const [result, setResult] = useState<StepResult | null>(null)
  const [state, setState] = useState<'idle' | 'running' | 'skipped'>('idle')
  const [error, setError] = useState<string | null>(null)

  const edit = async (patch: Partial<AutomationStep>): Promise<void> => {
    const next = { ...step, ...patch }
    onChange({ ...next, blocked: await window.amber.automation.check(next) })
  }

  const runIt = async (): Promise<void> => {
    setState('running')
    setError(null)
    try {
      setResult(await window.amber.automation.run(step))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setState('idle')
    }
  }

  return (
    <section className="card step" aria-label={LABELS[step.type]}>
      <div className="card-head">
        <div className="row" style={{ gap: 8 }}>
          {ICONS[step.type]}
          <h3>{LABELS[step.type]}</h3>
        </div>
        <div className="row">
          {step.blocked ? <span className="tag bad">Refused</span> : result ? <span className={`tag ${result.ok ? 'good' : 'warn'}`}>{result.ok ? 'Done' : 'Failed'}</span> : null}
          {state === 'skipped' ? (
            <span className="muted small">Skipped</span>
          ) : (
            <>
              <button type="button" className="btn ghost" disabled={state === 'running'} onClick={() => setState('skipped')}>
                Skip
              </button>
              <button type="button" className="btn primary" disabled={Boolean(step.blocked) || state === 'running' || result?.ok} onClick={() => void runIt()}>
                <Play aria-hidden /> {state === 'running' ? 'Running…' : 'Run'}
              </button>
            </>
          )}
        </div>
      </div>
      {step.why && <p className="muted small" style={{ margin: 0 }}>{step.why}</p>}
      {step.type === 'run_command' && (
        <>
          <textarea
            className="textarea"
            style={{ fontFamily: 'var(--mono)', minHeight: 60 }}
            value={step.command ?? ''}
            onChange={(e) => void edit({ command: e.target.value })}
            aria-label="Command"
            spellCheck={false}
          />
          <p className="muted small" style={{ margin: 0 }}>Runs in {step.cwd ?? 'no folder (choose one on the Files page)'}, for up to 2 minutes.</p>
        </>
      )}
      {step.type === 'open_url' && <code className="selectable">{step.url}</code>}
      {(step.type === 'open_path' || step.type === 'write_file') && <code className="selectable">{step.path}</code>}
      {step.type === 'write_file' && <pre className="code-block selectable">{step.content || '(empty file)'}</pre>}
      {step.type === 'notify' && <p style={{ margin: 0 }}>“{step.message}”</p>}
      {step.blocked && <Notice kind="error">Amber will not run this: {step.blocked}.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {result && <pre className="code-block selectable">{result.output}</pre>}
    </section>
  )
}

export function AutomationScreen() {
  const settings = useStore((s) => s.settings)
  const updateSettings = useStore((s) => s.updateSettings)
  const setScreen = useStore((s) => s.setScreen)
  const [task, setTask] = useState('')
  const [steps, setSteps] = useState<AutomationStep[]>([])
  const [drafting, setDrafting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<ActivityEntry[]>([])

  const loadLog = (): void => {
    void window.amber.app.activity(200).then((a) => setLog(a.filter((e) => e.kind === 'automation').slice(0, 12)))
  }
  useEffect(loadLog, [steps])

  const draft = async (): Promise<void> => {
    setError(null)
    setDrafting(true)
    setSteps([])
    try {
      setSteps(await window.amber.automation.draft(task))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setDrafting(false)
    }
  }

  const enable = (on: boolean): void => {
    if (on && !window.confirm('Turn automation on? Amber can then propose commands and file changes. Nothing runs until you press Run on each step.')) return
    void updateSettings({ automation: { enabled: on } })
    if (!on) void window.amber.automation.stop()
  }

  return (
    <div className="page">
      <PageHead
        title="Automation"
        hint="Describe a task. Amber suggests the steps, shows exactly what each one does, and you run them yourself."
        actions={
          <button type="button" className="btn danger" onClick={() => void window.amber.automation.stop().then(loadLog)} title="Cancel drafting and kill anything running">
            <Siren aria-hidden /> Emergency stop
          </button>
        }
      />
      <Card>
        <Setting title="Allow automation" hint="While this is off, Amber cannot suggest or run anything.">
          <Switch checked={settings.automation.enabled} label="Allow automation" onChange={enable} />
        </Setting>
        <Setting
          title="Folders it may use"
          hint={settings.files.grants.length ? settings.files.grants.join(', ') : 'None yet. Commands and new files need a folder you chose on the Files page.'}
        >
          <button type="button" className="btn" onClick={() => setScreen('files')}>
            Manage folders
          </button>
        </Setting>
      </Card>

      {settings.automation.enabled && (
        <Card title="New task">
          <textarea
            className="textarea"
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. List the five largest files in my Work folder, or make a notes.txt with today's to-do list"
            aria-label="Task"
          />
          <div className="row">
            <button type="button" className="btn primary" disabled={!task.trim() || drafting} onClick={() => void draft()}>
              {drafting ? 'Drafting steps…' : 'Draft steps'}
            </button>
            <span className="muted small">Nothing runs until you press Run on a step.</span>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
        </Card>
      )}

      {steps.map((s) => (
        <StepCard key={s.id} step={s} onChange={(next) => setSteps((all) => all.map((x) => (x.id === next.id ? next : x)))} />
      ))}

      <details className="more">
        <summary>What Amber will and won't do</summary>
        <p>
          Commands run with your Windows account, inside a folder you chose, and stop after two minutes. Amber refuses anything that touches Windows, installed
          programs, app data, the registry or saved passwords, downloads code, or shuts down the PC. It never overwrites an existing file. These checks catch
          obvious mistakes, so still read each command before you press Run.
        </p>
      </details>

      <Card title="Recent activity" hint="The full history is in Settings › Privacy.">
        {log.length === 0 ? (
          <p className="muted small">Nothing yet.</p>
        ) : (
          <table className="table">
            <tbody>
              {log.map((a) => (
                <tr key={a.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>
                    {new Date(a.at).toLocaleTimeString('en-GB')}
                  </td>
                  <td className="small selectable">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}
