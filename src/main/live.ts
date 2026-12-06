import type { LiveRow, LiveStatus } from '@shared/jobs'
import type { Agent } from '../agent'
import { audit } from '../agent/audit'
import { DeliveryChecker, LIVE_ISSUE_LABEL, makeLiveDataset, type LiveDelivery, type LivePoLine } from '../agent/liveFeed'
import { emit } from './events'

// The live monitor: streams the simulated site-delivery dataset (src/agent/liveFeed.ts) through
// plain-code checks, one delivery per tick, like a gate clerk scanning delivery notes. Flagged
// deliveries go to the audit log and the Overview; Start and Stop control the stream.

const SPEED_MS: Record<LiveStatus['speed'], number> = { slow: 1500, normal: 600, fast: 120 }

export class LiveMonitor {
  private data: { poLines: LivePoLine[]; stream: LiveDelivery[] } | null = null
  private checker: DeliveryChecker | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private status: LiveStatus = { running: false, speed: 'normal', total: 0, checked: 0, flagged: 0, by_issue: {}, agree: 0, recent: [], started_at: null }

  constructor(private readonly getAgent: () => Agent | null) {}

  private dataset(): { poLines: LivePoLine[]; stream: LiveDelivery[] } {
    if (!this.data) {
      this.data = makeLiveDataset()
      this.checker = new DeliveryChecker(this.data.poLines)
      this.status.total = this.data.stream.length
    }
    return this.data
  }

  /** The purchase-order lines the checks compare with. */
  poLines(): LivePoLine[] {
    return this.dataset().poLines
  }

  get(): LiveStatus {
    this.dataset()
    return this.status
  }

  start(speed: LiveStatus['speed'] = this.status.speed): LiveStatus {
    const { stream } = this.dataset()
    if (this.timer) clearInterval(this.timer)
    if (this.status.checked >= stream.length) this.restart()
    this.status = { ...this.status, running: true, speed, started_at: this.status.started_at ?? Date.now() }
    this.timer = setInterval(() => this.tick(), SPEED_MS[speed])
    this.record('live.started', `speed ${speed}, from delivery #${this.status.checked + 1}`)
    this.push()
    return this.status
  }

  stop(): LiveStatus {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (this.status.running) this.record('live.stopped', `${this.status.checked} checked, ${this.status.flagged} flagged`)
    this.status = { ...this.status, running: false }
    this.push()
    return this.status
  }

  /** Back to the first delivery, with fresh counters. */
  restart(): LiveStatus {
    const running = this.status.running
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.checker = new DeliveryChecker(this.dataset().poLines)
    this.status = { running: false, speed: this.status.speed, total: this.dataset().stream.length, checked: 0, flagged: 0, by_issue: {}, agree: 0, recent: [], started_at: null }
    this.updateOverview()
    if (running) return this.start(this.status.speed)
    this.push()
    return this.status
  }

  private tick(): void {
    const { stream } = this.dataset()
    const d = stream[this.status.checked]
    if (!d) {
      this.stop()
      return
    }
    const flags = this.checker!.check(d).map((f) => ({ ...f, label: LIVE_ISSUE_LABEL[f.issue] }))
    const row: LiveRow = { ...d, flags }
    const s = this.status
    s.checked++
    if ((flags.length > 0) === (d.planted_issue !== 'none')) s.agree++
    if (flags.length) {
      s.flagged++
      for (const f of flags) s.by_issue[f.label] = (s.by_issue[f.label] ?? 0) + 1
      const agent = this.getAgent()
      if (agent) {
        audit(agent.db, {
          actor: 'system',
          action: 'live.flagged',
          target: `${d.delivery_note} · ${d.po_number} · ${d.item}: ${flags.map((f) => f.label).join(', ')}`,
          outcome: 'flagged',
          details: { delivery: d.seq, date: d.date, time: d.time, gate: d.gate, vendor: d.vendor, quantity: `${d.quantity} ${d.unit}`, flags: flags.map((f) => ({ issue: f.issue, detail: f.detail, source: f.source })) },
        })
      }
    }
    s.recent = [row, ...s.recent].slice(0, 40)
    this.updateOverview()
    this.push()
  }

  /** The Overview shows how many deliveries were flagged, with the latest ones. */
  private updateOverview(): void {
    const agent = this.getAgent()
    if (!agent) return
    const s = this.status
    agent.liveSummary = s.checked
      ? { checked: s.checked, flagged: s.flagged, items: s.recent.filter((r) => r.flags.length).slice(0, 15).map((r) => `${r.date} ${r.time} ${r.delivery_note} ${r.po_number}: ${r.flags.map((f) => `${f.label} (${f.detail})`).join('; ')}`) }
      : null
  }

  private record(action: string, detail: string): void {
    const agent = this.getAgent()
    if (agent) audit(agent.db, { actor: 'user', action, target: 'Live monitor', outcome: 'ok', details: { detail } })
  }

  private push(): void {
    emit({ type: 'live:update', status: this.status })
  }
}
