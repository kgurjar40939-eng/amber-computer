import { daysBetween, type ToolContext } from '../context'
import { findItem } from '../findItem'
import type { Conflict, Source, SpecialistResult } from '../types'
import { itemTypeFor, leadTime } from './leadTime'

// schedule_risk: plain code, no AI. For each item, compares the promised delivery (purchase orders)
// with the date the schedule needs it (activity start) and that activity's float. It also asks the
// lead_time code for an honest range from past orders: when the promise looks on time but history
// says the item most likely arrives after it is needed, that disagreement is recorded as a conflict.

export interface ScheduleRiskItem {
  item_tag: string
  po_number: string | null
  promised_delivery: string | null
  activity_id: string | null
  activity: string | null
  needed_by: string | null
  float_days: number | null
  /** Promised delivery minus needed date; positive means late. */
  days_late: number | null
  risk: 'high' | 'medium' | 'low' | 'unknown'
  submittal_status: string | null
  schedule_match: string | null
  /** Range from past orders of this item type (lead_time), or null without history. */
  history_range: { earliest: string; likely: string; latest: string; based_on_orders: number } | null
  why: string
  confidence: number
}

export function scheduleRisk(input: Record<string, unknown>, ctx: ToolContext): SpecialistResult {
  const tags = Array.isArray(input.item_tags) ? input.item_tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().toUpperCase()) : []
  if (tags.length === 0) throw new Error('schedule_risk needs item_tags, e.g. ["CH-01"]')
  const { project } = ctx
  const pos = project.readCsv('purchase_orders.csv').rows
  const submittals = project.readCsv('submittal_log.csv').rows
  const sources: Source[] = []
  const conflicts: Conflict[] = []
  const quote = (file: string, row: number): Source => ({ file, location: `row ${row}`, quote: project.rawLine(file, row) })

  /** The lead_time range for this item, from past orders of its type (and vendor). */
  const history = (tag: string, itemName: string, vendor: string): ScheduleRiskItem['history_range'] => {
    const type = itemTypeFor(ctx, itemName)
    if (!type) return null
    const result = leadTime({ item_type: type, vendor, item_tag: tag }, ctx)
    const dates = result.output.range_dates as { earliest: string; likely: string; latest: string } | null
    if (!dates) return null
    conflicts.push(...(result.conflicts ?? []))
    return { ...dates, based_on_orders: Number(result.output.based_on_orders) }
  }

  const items: ScheduleRiskItem[] = tags.map((tag) => {
    const poRows = pos.filter((r) => r.values.item_tag?.toUpperCase() === tag)
    // A PO with several lines for one item: the latest promised date counts.
    const po = poRows.sort((a, b) => (b.values.promised_delivery ?? '').localeCompare(a.values.promised_delivery ?? ''))[0]
    const submittal = submittals.find((r) => r.values.item_tag?.toUpperCase() === tag)
    const link = findItem(project, tag).matches.filter((m) => m.file === 'schedule.csv')
    const activity = link[0]
    if (po) sources.push(quote('purchase_orders.csv', po.row))
    if (submittal) sources.push(quote('submittal_log.csv', submittal.row))
    if (activity?.row) sources.push(quote('schedule.csv', activity.row))

    const base = {
      item_tag: tag,
      po_number: po?.values.po_number ?? null,
      promised_delivery: po?.values.promised_delivery ?? null,
      activity_id: activity?.values?.activity_id ?? null,
      activity: activity?.values?.activity ?? null,
      needed_by: activity?.values?.start ?? null,
      float_days: activity?.values?.float_days ? Number(activity.values.float_days) : null,
      submittal_status: submittal?.values.status ?? null,
      schedule_match: activity ? `${activity.match} (${activity.why})` : null,
      history_range: po ? history(tag, po.values.item ?? '', po.values.vendor ?? '') : null,
    }
    if (!po || !activity || base.needed_by === null || base.float_days === null) {
      const missing = !po ? 'no purchase order line for this tag' : 'no schedule activity found for this item'
      return { ...base, days_late: null, risk: 'unknown', why: missing, confidence: 0.3 }
    }
    const daysLate = daysBetween(base.needed_by, base.promised_delivery!)
    let risk: ScheduleRiskItem['risk'] = 'low'
    let why = `promised ${base.promised_delivery}, needed ${base.needed_by}: ${daysLate > 0 ? `${daysLate} days late` : `${-daysLate} days early`}, float ${base.float_days} days`
    if (daysLate > base.float_days) risk = 'high'
    else if (daysLate > 0) risk = 'medium'
    // An unapproved submittal on a tight activity can still push delivery.
    if (risk === 'low' && base.float_days <= 5 && base.submittal_status && !/approved/i.test(base.submittal_status) && daysLate > -7) {
      risk = 'medium'
      why += `; submittal not approved (${base.submittal_status}) with little float`
    }
    let confidence = 0.95
    if (activity.match === 'possible') confidence -= 0.25
    if (link.length > 1) confidence -= 0.1
    // The promise says on time, but past orders say it most likely arrives after it is needed.
    const h = base.history_range
    if (h && daysLate <= 0 && h.likely > base.needed_by) {
      confidence -= 0.25
      why += `; but past orders put delivery at ${h.earliest} to ${h.latest} (likely ${h.likely})`
      conflicts.push({
        about: tag,
        between: [`purchase_orders.csv (${base.po_number} promise ${base.promised_delivery})`, `lead_time history (${h.based_on_orders} past orders)`],
        detail: `The promise ${base.promised_delivery} meets the need date ${base.needed_by}, but past orders put ${tag} at ${h.earliest} to ${h.latest} (likely ${h.likely}), after it is needed.`,
      })
    }
    return { ...base, days_late: daysLate, risk, why, confidence: Math.round(confidence * 100) / 100 }
  })

  // One conflict per item is enough (lead_time may report the same disagreement).
  const unique = conflicts.filter((c, i) => conflicts.findIndex((x) => x.about === c.about) === i)
  return {
    output: { today: ctx.today, items },
    sources,
    confidence: Math.min(...items.map((i) => i.confidence)),
    conflicts: unique,
    checked_how:
      'Plain code: promised_delivery from purchase_orders.csv compared with the activity start and float in schedule.csv; the schedule row was linked with find_item (tag or name match); each promise was also compared with the lead_time range from past orders. Every row used is quoted exactly.',
  }
}
