import { useState } from 'react'
import type { Report } from '@shared/jobs'

// The final report of a job: a readable version, the raw JSON, and a copy button.

const percent = (n: number): string => `${Math.round(n * 100)}%`

export function JobReport({ report }: { report: Report }) {
  const [raw, setRaw] = useState(false)
  const [copied, setCopied] = useState(false)
  const json = JSON.stringify(report, null, 2)

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(json)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row">
        <button type="button" className="btn" onClick={() => setRaw(!raw)}>
          {raw ? 'Show readable report' : 'Show raw JSON'}
        </button>
        <button type="button" className="btn ghost" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy JSON'}
        </button>
        <span className="muted small">
          {report.usage.model || 'no model'} · {report.usage.calls} calls · {report.usage.input_tokens.toLocaleString()} + {report.usage.output_tokens.toLocaleString()} tokens ·{' '}
          {report.usage.seconds} s
        </span>
      </div>

      {raw ? (
        <pre className="json-view">{json}</pre>
      ) : (
        <>
          <p style={{ margin: 0 }}>{report.summary}</p>

          {report.findings.length > 0 && <h3>Findings</h3>}
          {report.findings.map((f, i) => (
            <div key={i} className="finding">
              <div className="row spread">
                <span>{f.statement}</span>
                <span className={`tag ${f.confidence >= 0.7 ? 'good' : 'warn'}`}>confidence {percent(f.confidence)}</span>
              </div>
              {f.sources.map((s, j) => (
                <div key={j} className="source-line">
                  {s.file} · {s.location} · <q>{s.quote}</q>
                </div>
              ))}
            </div>
          ))}

          {report.at_risk_items.length > 0 && (
            <>
              <h3>At risk</h3>
              <table className="table log-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Risk</th>
                    <th>Why</th>
                    <th>What to do</th>
                  </tr>
                </thead>
                <tbody>
                  {report.at_risk_items.map((a, i) => (
                    <tr key={i}>
                      <td>{a.item}</td>
                      <td>{a.risk}</td>
                      <td>{a.why}</td>
                      <td>{a.action ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {report.flags.length > 0 && (
            <div className="notice warn">Not found in the project data (check these): {report.flags.join(', ')}</div>
          )}

          {report.specialists_used.length > 0 && <h3>Specialists used</h3>}
          {report.specialists_used.map((s, i) => (
            <div key={i} className="source-line">
              <strong>{s.name}</strong> (action #{s.step}): {s.checked_how}
            </div>
          ))}
        </>
      )}
    </div>
  )
}
