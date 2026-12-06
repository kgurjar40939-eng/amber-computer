import type { Overview, OverviewMetric } from '../shared/jobs'
import { listAudit } from './audit'
import type { ToolContext } from './context'
import type { Agent } from './index'
import { scheduleRisk } from './specialists/scheduleRisk'

// The Overview screen's numbers. Each one is computed from real records when asked, and says where
// it comes from; nothing is estimated and no model is called to draw this screen.

// A status that starts with one of these words (so "Not submitted" does not count as submitted).
const DONE_STATUSES = /^(approved|submitted|under review)/i

export function buildOverview(agent: Agent): Overview {
  const { today, day } = agent.today()
  const jobs = agent.listJobs()
  const metrics: OverviewMetric[] = []
  const add = (label: string, items: string[], source: string): void => {
    metrics.push({ label, value: items.length, source, items })
  }

  add('Active jobs', jobs.filter((j) => j.status !== 'done' && j.status !== 'failed').map((j) => j.id), "Jobs that are running or waiting (Amber's jobs database)")
  add('Approvals waiting for you', agent.pendingApprovals().map((a) => `#${a.id} ${a.summary}`), 'Approvals with status pending, across all jobs')
  add('Questions waiting for you', jobs.filter((j) => j.status === 'waiting_human').map((j) => j.id), 'Jobs paused until a person answers')

  // Records of the project: computed in code from the CSV files, never by the model.
  try {
    const rows = agent.project.readCsv('submittal_log.csv').rows
    const overdue = rows.filter((r) => (r.values.required_by ?? '') < today && r.values.required_by && !DONE_STATUSES.test(r.values.status ?? ''))
    add('Overdue submittals', overdue.map((r) => `${r.values.id} ${r.values.item_tag} (due ${r.values.required_by}, ${r.values.status})`), `submittal_log.csv on ${today}: required_by before today and not submitted, under review or approved`)
  } catch {
    // The project has no submittal log.
  }
  try {
    const tags = [...new Set(agent.project.readCsv('purchase_orders.csv').rows.map((r) => r.values.item_tag ?? '').filter(Boolean))]
    const ctx = { project: agent.project, today } as unknown as ToolContext
    const items = (scheduleRisk({ item_tags: tags }, ctx).output.items as { item_tag: string; risk: string; why: string }[]).filter((i) => i.risk === 'high')
    add('Deliveries later than the schedule allows', items.map((i) => `${i.item_tag}: ${i.why}`), `schedule_risk (plain code) on purchase_orders.csv and schedule.csv on ${today}: promised later than needed by more than the float`)
  } catch {
    // The project has no purchase orders or schedule.
  }

  if (agent.liveSummary) {
    const live = agent.liveSummary
    metrics.push({ label: 'Site deliveries flagged (live monitor)', value: live.flagged, source: `Live monitor: ${live.checked.toLocaleString('en-US')} simulated deliveries checked in code against their purchase orders; latest flags below`, items: live.items })
  }

  const recent = listAudit(agent.db, { limit: 5000 })
    .slice(-12)
    .reverse()
    .map((e) => ({ at: e.at, actor: e.actor, action: e.action, job_id: e.job_id, target: e.target, outcome: e.outcome }))
  return { today, day, metrics, recent }
}
