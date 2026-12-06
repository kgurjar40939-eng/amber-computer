import { useCallback, useEffect, useState } from 'react'
import type { Overview } from '@shared/jobs'
import { Card, PageHead } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

// What needs attention now. Every number is computed from real records and says where it comes
// from; open one to see the items behind it. No AI call is made to draw this screen.

/** Getting started: each step is ticked from the real state of the app, not from a click. */
function GettingStarted({ overview }: { overview: Overview }) {
  const setScreen = useStore((s) => s.setScreen)
  const [keys, setKeys] = useState<{ gemini: boolean; groq: boolean } | null>(null)
  const [jobs, setJobs] = useState(0)
  useEffect(() => {
    void window.amber.jobs.keysStatus().then(setKeys)
    void window.amber.jobs.list().then((l) => setJobs(l.length))
  }, [overview])
  const decided = overview.recent.some((e) => e.action === 'approval.decided')
  const steps = [
    { done: Boolean(keys?.gemini || keys?.groq), text: 'Add a free Gemini or Groq key', action: () => setScreen('models'), label: 'Open AI models' },
    { done: jobs > 0, text: 'Give Amber a job (try an example on the Command Center)', action: () => setScreen('jobs'), label: 'Open Command Center' },
    { done: decided, text: 'Approve or reject an action Amber proposes', action: () => setScreen('approvals'), label: 'Open Approvals' },
    { done: overview.day > 1, text: 'Press Next day to move the project clock and see vendors reply', action: () => setScreen('jobs'), label: 'Open Command Center' },
  ]
  if (steps.every((s) => s.done)) return null
  return (
    <Card title="Getting started" hint="Four short steps. Each is ticked automatically when it is done.">
      {steps.map((s) => (
        <div key={s.text} className="row spread">
          <span>
            {s.done ? '✓' : '○'} {s.text}
          </span>
          {!s.done && (
            <button type="button" className="btn ghost" onClick={s.action}>
              {s.label}
            </button>
          )}
        </div>
      ))}
    </Card>
  )
}

export function OverviewScreen() {
  const openJob = useStore((s) => s.openJob)
  const [overview, setOverview] = useState<Overview | null>(null)
  const load = useCallback(() => void window.amber.jobs.overview().then(setOverview), [])
  useEffect(() => {
    load()
    return onAmberEvent((event) => {
      if (event.type === 'jobs:update') load()
    })
  }, [load])

  if (!overview) return <div className="page wide"><p className="muted">Loading…</p></div>
  return (
    <div className="page wide">
      <PageHead title="Overview" hint={`Project day ${overview.day} · ${overview.today}. Every number says where it comes from; open it to see the items.`} />
      <GettingStarted overview={overview} />
      <div className="metric-grid">
        {overview.metrics.map((m) => (
          <details key={m.label} className="metric">
            <summary>
              <span className="metric-value">{m.value}</span>
              <span className="metric-label">{m.label}</span>
            </summary>
            <span className="source-line">Source: {m.source}</span>
            {m.items.length > 0 ? (
              <ul className="metric-items">
                {m.items.map((item) => (
                  <li key={item}>{item.startsWith('job-') ? <button type="button" className="inline-link" onClick={() => openJob(item)}>{item}</button> : item}</li>
                ))}
              </ul>
            ) : (
              <span className="muted small">None.</span>
            )}
          </details>
        ))}
      </div>
      <Card title="Recent activity" hint="The latest events from the audit log.">
        {overview.recent.length === 0 && <p className="muted small">Nothing yet.</p>}
        {overview.recent.map((e, i) => (
          <div key={i} className="source-line">
            {new Date(e.at).toLocaleString('en-GB')} · {e.actor === 'user' ? 'You' : e.actor === 'agent' ? 'Amber' : 'System'} · {e.action} · {e.outcome}
            {e.target ? ` · ${e.target.slice(0, 120)}` : ''}
            {e.job_id ? (
              <>
                {' · '}
                <button type="button" className="inline-link" onClick={() => openJob(e.job_id!)}>
                  {e.job_id}
                </button>
              </>
            ) : null}
          </div>
        ))}
      </Card>
    </div>
  )
}
