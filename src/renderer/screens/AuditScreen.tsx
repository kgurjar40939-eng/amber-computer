import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AuditView } from '@shared/jobs'
import { PageHead } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

// The audit log: who did what and when (jobs started, approvals, external actions, refused tools,
// flagged content, answers, simulated days), searchable, with a check that no row was changed.

const LABELS: Record<string, string> = {
  'job.started': 'Job started',
  'job.finished': 'Job finished',
  'approval.requested': 'Approval asked',
  'approval.decided': 'Approval decided',
  'external.action': 'External action carried out',
  'approved.action': 'Approved change carried out',
  'tool.denied': 'Tool refused by policy',
  'content.flagged': 'Suspicious content flagged',
  'attachment.refused': 'Attachment refused',
  'human.answered': 'Question answered',
  'plan.approved': 'Plan approved',
  'day.advanced': 'Next day',
  'model.failed': 'AI model failed',
}

export function AuditScreen() {
  const openJob = useStore((s) => s.openJob)
  const [view, setView] = useState<AuditView | null>(null)
  const [search, setSearch] = useState('')
  const [actor, setActor] = useState('all')
  const load = useCallback(() => void window.amber.jobs.audit().then(setView), [])
  useEffect(() => {
    load()
    return onAmberEvent((event) => {
      if (event.type === 'jobs:update') load()
    })
  }, [load])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (view?.events ?? [])
      .filter((e) => actor === 'all' || e.actor === actor)
      .filter((e) => !q || `${e.action} ${LABELS[e.action] ?? ''} ${e.target ?? ''} ${e.job_id ?? ''} ${e.outcome} ${JSON.stringify(e.details)}`.toLowerCase().includes(q))
      .reverse()
  }, [view, search, actor])

  return (
    <div className="page wide">
      <PageHead title="Audit and Activity" hint="Every governance event, newest first. Each row carries the fingerprint of the one before it, so a changed or deleted row is detected." />
      {view && (
        <div className={`notice ${view.verified.ok ? 'ok' : 'error'}`}>
          {view.verified.ok
            ? `Record intact: ${view.verified.checked} events checked, none changed.`
            : `Warning: the record was changed at event #${view.verified.brokenAt}. Events from there on cannot be trusted.`}
        </div>
      )}
      <div className="row">
        <input className="input grow" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search events (e.g. email, CH-01, rejected)" aria-label="Search events" />
        <select className="select" style={{ width: 160 }} value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Who">
          <option value="all">Everyone</option>
          <option value="user">You</option>
          <option value="agent">Amber</option>
          <option value="system">System</option>
        </select>
      </div>
      {rows.length === 0 && <p className="empty">No events yet. Start a job on the Command Center and its steps will be recorded here.</p>}
      {rows.length > 0 && (
        <table className="table log-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Outcome</th>
              <th>Job</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">
                  #{e.id}
                  <br />
                  <span className="muted small">{new Date(e.at).toLocaleString('en-GB')}</span>
                </td>
                <td>{e.actor === 'user' ? 'You' : e.actor === 'agent' ? 'Amber' : 'System'}</td>
                <td>
                  <strong>{LABELS[e.action] ?? e.action}</strong>
                  {e.target && <div className="source-line">{e.target}</div>}
                </td>
                <td>
                  <span className={`tag ${['denied', 'failed', 'rejected'].includes(e.outcome) ? 'bad' : e.outcome === 'flagged' || e.outcome === 'requested' ? 'warn' : 'good'}`}>{e.outcome}</span>
                </td>
                <td>
                  {e.job_id && (
                    <button type="button" className="inline-link" onClick={() => openJob(e.job_id!)}>
                      {e.job_id}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
