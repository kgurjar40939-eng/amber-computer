import { useState } from 'react'
import type { Action, JobStatus, JobView } from '@shared/jobs'
import { JobReport } from './JobReport'
import { errorText } from './ui'

// One job: what it is waiting for, approvals, the plan, conflicts and questions, memory, the live
// action log and the final report.

export const STATUS_LABEL: Record<JobStatus, string> = {
  running: 'Working',
  waiting_approval: 'Needs your approval',
  waiting_event: 'Waiting',
  waiting_human: 'Question for you',
  done: 'Done',
  failed: 'Failed',
}

export const statusClass = (status: JobStatus): string => (status === 'done' ? 'good' : status === 'failed' ? 'bad' : status === 'running' ? '' : 'warn')

const PLAN_MARK = { done: '✓', doing: '●', pending: '○', skipped: '–' } as const

const short = (value: unknown, max = 110): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** What an action did, in one short line. */
function result(a: Action): string {
  const out = (a.output ?? {}) as Record<string, unknown>
  if (a.kind === 'model') {
    const calls = (out.tool_calls as string[] | undefined) ?? []
    return calls.length ? `asked for ${calls.map((c) => c.split('(')[0]).join(', ')}` : short(out.text)
  }
  if (out.error) return `error: ${short(out.error)}`
  if (a.kind === 'specialist') return `confidence ${String(out.confidence ?? '?')}: ${short(out.checked_how, 90)}`
  if (a.kind === 'approval') return out.decision ? `${String(out.decision)} by a human` : `waiting for approval #${String(out.approval_id)}`
  if (a.kind === 'retry') return `failed, retrying once: ${short(out.error)}`
  const count = (key: string): number => (Array.isArray(out[key]) ? (out[key] as unknown[]).length : 0)
  switch (a.name) {
    case 'set_plan':
    case 'update_plan':
      return `plan updated (${count('plan')} steps)`
    case 'query_csv':
      return `${String(out.total)} row(s)`
    case 'read_inbox':
      return `${count('messages')} message(s)`
    case 'read_document':
      return `${count('sections')} part(s) of ${String(out.file)}`
    case 'search_documents':
      return `${count('passages')} passage(s)`
    case 'find_item':
      return `${count('matches')} match(es)${out.tag ? ` for ${String(out.tag)}` : ''}`
    case 'read_photo':
      return `${count('lines')} line(s) read, ${count('unreadable')} unreadable`
    case 'list_files':
      return `${count('files')} file(s)`
    case 'send_email':
      return out.already_done || out.already_sent ? 'already sent: not repeated' : `sent to ${String(out.to)} (${String(out.file)})`
    case 'update_submittal_log':
      return `${String(out.id)}: ${JSON.stringify(out.old)} → ${JSON.stringify(out.new)}`
    case 'wait_for':
      return `waiting until ${String(out.until)}`
    case 'finish':
      return `report written: ${String(out.findings_kept)} finding(s), ${String(out.needs_human)} for a human`
    default:
      return short(out)
  }
}

function ApprovalCard({ approval, onDone }: { approval: JobView['pending_approvals'][number]; onDone(): void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const decide = async (approve: boolean): Promise<void> => {
    setBusy(true)
    try {
      await window.amber.jobs.decide(approval.id, approve)
      onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const args = approval.args
  return (
    <div className="approval">
      <strong>
        Approval #{approval.id}: {approval.summary}
      </strong>
      {approval.tool === 'send_email' ? (
        <pre>{`To: ${String(args.to)}\nSubject: ${String(args.subject)}\n\n${String(args.body)}`}</pre>
      ) : (
        <pre>{JSON.stringify(args, null, 2)}</pre>
      )}
      {error && <div className="notice error">{error}</div>}
      <div className="row">
        <button type="button" className="btn primary" disabled={busy} onClick={() => void decide(true)}>
          Approve
        </button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void decide(false)}>
          Reject
        </button>
        <span className="muted small">This cannot be undone, so Amber waits for you. It runs at most once.</span>
      </div>
    </div>
  )
}

function AnswerBox({ job, onDone }: { job: JobView; onDone(): void }) {
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState<string | null>(null)
  const send = async (): Promise<void> => {
    try {
      await window.amber.jobs.answer(job.id, answer)
      setAnswer('')
      onDone()
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="approval">
      <strong>Amber asks: {job.waiting?.question}</strong>
      {job.waiting?.why && <span className="small muted">{job.waiting.why}</span>}
      <textarea className="textarea" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" />
      {error && <div className="notice error">{error}</div>}
      <div className="row">
        <button type="button" className="btn primary" disabled={!answer.trim()} onClick={() => void send()}>
          Answer
        </button>
      </div>
    </div>
  )
}

/** A plan-only job has made its plan: approve it to let Amber carry it out, or ask for changes. */
function PlanApproval({ job, onDone }: { job: JobView; onDone(): void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
      setNote('')
      onDone()
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="approval">
      <strong>The plan is ready for your review</strong>
      {job.waiting?.question && <span className="small">{job.waiting.question}</span>}
      <span className="muted small">Nothing has been changed yet. Approving lets Amber carry out the plan below; emails and orders will still come to you for approval.</span>
      <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional: what to change or keep in mind" aria-label="Notes on the plan" />
      {error && <div className="notice error">{error}</div>}
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void act(() => window.amber.jobs.approvePlan(job.id, note))}>
          Approve plan and run
        </button>
        <button type="button" className="btn" disabled={!note.trim()} onClick={() => void act(() => window.amber.jobs.answer(job.id, `Please change the plan: ${note}`))}>
          Ask for changes
        </button>
      </div>
    </div>
  )
}

/** What Amber is doing right now, from its latest step. */
function working(job: JobView): string {
  const last = job.actions[job.actions.length - 1]
  if (!last) return 'Reading the job and making a plan'
  if (last.kind === 'model') return 'Thinking about the next step'
  return `Last step: ${last.kind === 'specialist' ? 'specialist ' : ''}${last.name}`
}

/** One job as Amber's reply in the chat: status, approvals, plan, conflicts, memory, report and log. */
export function JobDetail({ job, onChanged }: { job: JobView; onChanged(): void }) {
  const report = job.report
  const conflicts = report?.conflicts ?? job.conflicts
  return (
    <div className="stack" style={{ gap: 20 }}>
      {job.status === 'running' && (
        <div className="working" role="status">
          <span className="dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          Working · step {job.actions.length + 1} · {working(job)}
        </div>
      )}
      {job.status === 'failed' && <div className="notice error">This job stopped with an error. The action log below shows the last steps; you can start it again as a new job.</div>}

      {job.status === 'waiting_event' && (
        <div className="notice warn">
          Waiting{job.waiting?.reason ? ` for: ${job.waiting.reason}` : ''}
          {job.waiting?.until ? ` (until ${job.waiting.until})` : ''}. Press Next day to move the project clock forward.
        </div>
      )}
      {job.status === 'waiting_human' && (job.options.mode === 'plan' ? <PlanApproval job={job} onDone={onChanged} /> : <AnswerBox job={job} onDone={onChanged} />)}
      {job.pending_approvals.map((a) => (
        <ApprovalCard key={a.id} approval={a} onDone={onChanged} />
      ))}

      <section className="stack">
        <h3>Plan</h3>
        {job.plan.length === 0 && <p className="muted small">The plan appears after the first step.</p>}
        <ol className="plan-list">
          {job.plan.map((s) => (
            <li key={s.id} className={`plan-step ${s.status}`}>
              <span className="mark">{PLAN_MARK[s.status]}</span>
              <span className="grow">
                {s.step}
                {s.note && <span className="muted small"> · {s.note}</span>}
              </span>
              <span className="tag">{s.handler}</span>
            </li>
          ))}
        </ol>
      </section>

      {(conflicts.length > 0 || (report?.needs_human.length ?? 0) > 0) && (
        <section className="stack">
          <h3>Conflicts and questions for a human</h3>
          {conflicts.map((c, i) => (
            <div key={`c${i}`} className="notice warn">
              <strong>Conflict about {c.about}</strong> ({c.between.join(' vs ')}): {c.detail}
            </div>
          ))}
          {report?.needs_human.map((n, i) => (
            <div key={`n${i}`} className="notice">
              <strong>{n.question}</strong> <span className="muted small">{n.why}</span>
            </div>
          ))}
        </section>
      )}

      {(job.memory_used.length > 0 || (report?.memory_added.length ?? 0) > 0) && (
        <section className="stack">
          <h3>Memory</h3>
          {job.memory_used.map((f) => (
            <div key={`u${f.id}`} className="source-line">
              Used (from memory) #{f.id}: {f.fact} · source: {f.source}
            </div>
          ))}
          {report?.memory_added.map((f) => (
            <div key={`a${f.id}`} className="source-line">
              Added #{f.id}: {f.fact} · source: {f.source}
            </div>
          ))}
        </section>
      )}

      {report && (
        <section className="stack">
          <h3>Final report</h3>
          <JobReport report={report} />
        </section>
      )}

      <details className="log-details">
        <summary>
          Action log ({job.actions.length} steps) <span className="muted small">· every model call, tool, specialist, approval and retry, with its source</span>
        </summary>
        <table className="table log-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Tool or specialist</th>
              <th>Input</th>
              <th>Result</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {[...job.actions].reverse().map((a) => (
              <tr key={a.id}>
                <td className="nowrap">
                  #{a.id}
                  <br />
                  <span className="muted small">
                    {a.day} {new Date(a.at).toLocaleTimeString('en-GB')}
                  </span>
                </td>
                <td>
                  <span className={`tag ${a.status === 'failed' ? 'bad' : a.kind === 'specialist' ? 'good' : a.kind === 'approval' || a.kind === 'retry' ? 'warn' : ''}`}>{a.kind}</span>
                  <br />
                  {a.name}
                </td>
                <td>
                  <code>{a.kind === 'model' ? '' : short(a.input)}</code>
                </td>
                <td>
                  <code>{result(a)}</code>
                </td>
                <td>
                  <code>{a.sources[0] ? `${a.sources[0].file} · ${a.sources[0].location}${a.sources.length > 1 ? ` (+${a.sources.length - 1})` : ''}` : ''}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
