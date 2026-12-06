import { Play, RotateCcw, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { LiveStatus } from '@shared/jobs'
import { errorText, PageHead } from '../components/ui'
import { onAmberEvent } from '../store'

// The live monitor: Start streams a simulated dataset of 20,000 site deliveries (120 purchase
// orders, 12 vendors) through plain-code checks, one delivery at a time, like a gate clerk scanning
// delivery notes. Each row is checked against its PO; problems are flagged with the reason and the
// source, written to the audit log and counted on the Overview. Stop pauses it.

const pct = (a: number, b: number): string => (b ? `${((a / b) * 100).toFixed(1)}%` : '–')

export function LiveScreen() {
  const [status, setStatus] = useState<LiveStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.amber.live.status().then(setStatus)
    return onAmberEvent((event) => {
      if (event.type === 'live:update') setStatus(event.status)
    })
  }, [])

  const act = async (fn: () => Promise<LiveStatus>): Promise<void> => {
    setError(null)
    try {
      setStatus(await fn())
    } catch (e) {
      setError(errorText(e))
    }
  }

  const s = status
  return (
    <div className="page wide">
      <PageHead
        title="Live monitor"
        hint="Streams a simulated dataset of 20,000 site deliveries (120 purchase orders, 12 vendors) and checks each one as it arrives, in plain code: unknown PO, item not on the PO, wrong vendor, more than ordered, duplicate delivery note, very late. About 7% of the rows have a problem planted in them, so you can see whether every one is caught."
        actions={
          <>
            <select className="select" style={{ width: 'auto' }} value={s?.speed ?? 'normal'} onChange={(e) => s?.running && void act(() => window.amber.live.start(e.target.value as LiveStatus['speed']))} onInput={(e) => !s?.running && setStatus(s ? { ...s, speed: (e.target as HTMLSelectElement).value as LiveStatus['speed'] } : s)} aria-label="Speed">
              <option value="slow">Slow</option>
              <option value="normal">Normal</option>
              <option value="fast">Fast</option>
            </select>
            {s?.running ? (
              <button type="button" className="btn danger" onClick={() => void act(() => window.amber.live.stop())}>
                <Square aria-hidden /> Stop
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => void act(() => window.amber.live.start(s?.speed ?? 'normal'))}>
                <Play aria-hidden /> {s?.checked ? 'Resume' : 'Start'}
              </button>
            )}
            <button type="button" className="btn ghost" disabled={!s?.checked} onClick={() => void act(() => window.amber.live.restart())} title="Back to the first delivery, with fresh counters">
              <RotateCcw aria-hidden /> Restart
            </button>
          </>
        }
      />
      {error && <div className="notice error">{error}</div>}

      <div className="live-state">
        <span className={`live-dot${s?.running ? ' on' : ''}`} aria-hidden />
        {s?.running ? `Live · checking one delivery every ${s.speed === 'fast' ? '0.1' : s.speed === 'slow' ? '1.5' : '0.6'} s` : s?.checked ? 'Stopped' : 'Not started'}
        {s?.recent[0] && <span className="muted small"> · last: {s.recent[0].date} {s.recent[0].time}, {s.recent[0].gate}</span>}
      </div>

      <div className="live-stats">
        <div className="live-stat">
          <span className="metric-value">{(s?.checked ?? 0).toLocaleString('en-US')}</span>
          <span className="metric-label">deliveries checked of {(s?.total ?? 20000).toLocaleString('en-US')}</span>
        </div>
        <div className="live-stat warn">
          <span className="metric-value">{(s?.flagged ?? 0).toLocaleString('en-US')}</span>
          <span className="metric-label">flagged ({pct(s?.flagged ?? 0, s?.checked ?? 0)})</span>
        </div>
        <div className="live-stat good">
          <span className="metric-value">{pct(s?.agree ?? 0, s?.checked ?? 0)}</span>
          <span className="metric-label">agree with the planted labels</span>
        </div>
        <div className="live-stat">
          <span className="metric-issues">
            {s && Object.keys(s.by_issue).length ? Object.entries(s.by_issue).sort((a, b) => b[1] - a[1]).map(([k, v]) => <span key={k} className="tag warn">{k}: {v}</span>) : <span className="muted small">Problems found will be counted here</span>}
          </span>
        </div>
      </div>

      <table className="table live-table">
        <thead>
          <tr>
            <th>#</th>
            <th>When</th>
            <th>Delivery note</th>
            <th>PO</th>
            <th>Item</th>
            <th>Qty</th>
            <th>Vendor</th>
            <th>Check</th>
          </tr>
        </thead>
        <tbody>
          {!s?.recent.length && (
            <tr>
              <td colSpan={8} className="muted">
                Press Start: deliveries appear here as they arrive, newest first. Flagged ones also go to Audit and Activity and the Overview.
              </td>
            </tr>
          )}
          {s?.recent.map((r) => (
            <tr key={r.seq} className={r.flags.length ? 'flagged' : ''}>
              <td className="nowrap">{r.seq}</td>
              <td className="nowrap">
                {r.date} {r.time}
                <br />
                <span className="muted small">{r.gate}</span>
              </td>
              <td className="nowrap">{r.delivery_note}</td>
              <td className="nowrap">{r.po_number}</td>
              <td>{r.item}</td>
              <td className="nowrap">
                {r.quantity.toLocaleString('en-US')} {r.unit}
              </td>
              <td>{r.vendor}</td>
              <td>
                {r.flags.length ? (
                  r.flags.map((f) => (
                    <div key={f.issue}>
                      <span className="tag warn">{f.label}</span> {f.detail}
                      <div className="muted small">source: {f.source}</div>
                    </div>
                  ))
                ) : (
                  <span className="tag good">OK</span>
                )}
                {r.planted_issue !== 'none' && <div className="muted small">planted: {r.planted_issue.replace(/_/g, ' ')}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        The dataset is fictional and generated with a fixed seed, so it is the same on every computer (src/agent/liveFeed.ts; a CSV copy is in docs/dataset/live). No AI model is called: the checks are
        plain code, so the stream costs nothing and runs offline.
      </p>
    </div>
  )
}
