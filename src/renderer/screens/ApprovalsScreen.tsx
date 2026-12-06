import { useCallback, useEffect, useState } from 'react'
import type { PendingApproval } from '@shared/jobs'
import { errorText, PageHead } from '../components/ui'
import { onAmberEvent, useStore } from '../store'

// Every action waiting for a person, across all jobs: exactly what will happen, and Approve,
// Reject or Request changes. Nothing is sent or ordered until someone decides here.

function ApprovalItem({ approval, onDone }: { approval: PendingApproval; onDone(): void }) {
  const openJob = useStore((s) => s.openJob)
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const decide = async (approve: boolean, changes = ''): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.amber.jobs.decide(approval.id, approve, changes)
      onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const a = approval.args
  return (
    <div className="approval">
      <div className="row spread">
        <strong>
          #{approval.id} {approval.summary}
        </strong>
        <button type="button" className="inline-link" onClick={() => openJob(approval.job_id)}>
          Open job
        </button>
      </div>
      <span className="muted small">
        Job: {approval.job_goal}
        {approval.asked_at ? ` · asked ${new Date(approval.asked_at).toLocaleString('en-GB')}` : ''}
      </span>
      <pre>{approval.tool === 'send_email' ? `To: ${String(a.to)}\nSubject: ${String(a.subject)}\n\n${String(a.body)}` : JSON.stringify(a, null, 2)}</pre>
      {asking && (
        <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change? e.g. Ask for the submittal by 10 December and mention activity A-110." aria-label="Changes to ask for" />
      )}
      {error && <div className="notice error">{error}</div>}
      <div className="row">
        <button type="button" className="btn primary" disabled={busy} onClick={() => void decide(true)}>
          Approve
        </button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void decide(false)}>
          Reject
        </button>
        {asking ? (
          <button type="button" className="btn" disabled={busy || !note.trim()} onClick={() => void decide(false, note)}>
            Send change request
          </button>
        ) : (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsking(true)}>
            Request changes
          </button>
        )}
      </div>
    </div>
  )
}

export function ApprovalsScreen() {
  const [items, setItems] = useState<PendingApproval[] | null>(null)
  const load = useCallback(() => void window.amber.jobs.approvals().then(setItems), [])
  useEffect(() => {
    load()
    return onAmberEvent((event) => {
      if (event.type === 'jobs:update') load()
    })
  }, [load])

  return (
    <div className="page wide">
      <PageHead
        title="Approvals"
        hint="Emails, orders and other actions Amber has prepared but cannot carry out without you. Each one runs at most once, and only after you approve it."
      />
      {items === null && <p className="muted">Loading…</p>}
      {items?.length === 0 && <p className="empty">Nothing is waiting for you. When a job wants to send an email or place an order, it appears here first.</p>}
      {items?.map((a) => <ApprovalItem key={a.id} approval={a} onDone={load} />)}
    </div>
  )
}
