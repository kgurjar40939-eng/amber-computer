import { addDays, daysBetween, isDate, type ToolContext } from '../context'
import { itemWords } from '../findItem'
import type { Conflict, Source, SpecialistResult } from '../types'

// lead_time: plain code, no AI. From past orders in lead_times.csv, gives delivery as a range
// (earliest, likely, latest) and says how many orders it is based on. Few orders, lower confidence.

const median = (sorted: number[]): number => {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

/** The item type in lead_times.csv that best fits an item's name ("Diesel generator set" -> "generator"), or null. */
export function itemTypeFor(ctx: ToolContext, itemName: string): string | null {
  const words = itemWords(itemName)
  let best: { type: string; score: number } | null = null
  for (const r of ctx.project.readCsv('lead_times.csv').rows) {
    const type = r.values.item_type ?? ''
    const typeWords = [...itemWords(type)]
    const score = typeWords.filter((w) => words.has(w)).length / (typeWords.length || 1)
    if (score > 0 && (!best || score > best.score)) best = { type, score }
  }
  return best && best.score >= 0.5 ? best.type : null
}

/** Confidence from the number of past orders: 4 or more is solid, one is a guess. */
const confidenceFor = (n: number): number => (n >= 4 ? 0.85 : n === 3 ? 0.75 : n === 2 ? 0.6 : n === 1 ? 0.4 : 0)

export function leadTime(input: Record<string, unknown>, ctx: ToolContext): SpecialistResult {
  const { project } = ctx
  const itemType = typeof input.item_type === 'string' ? input.item_type : ''
  const vendor = typeof input.vendor === 'string' ? input.vendor.trim().toLowerCase() : ''
  const tag = typeof input.item_tag === 'string' ? input.item_tag.trim().toUpperCase() : ''
  if (!itemType) throw new Error('lead_time needs item_type, e.g. "generator"')

  const all = project.readCsv('lead_times.csv').rows
  const typeWords = itemWords(itemType)
  const ofType = all.filter((r) => [...itemWords(r.values.item_type ?? '')].some((w) => typeWords.has(w)))
  let rows = vendor ? ofType.filter((r) => (r.values.vendor ?? '').toLowerCase().includes(vendor)) : ofType
  let note = ''
  if (vendor && rows.length === 0 && ofType.length > 0) {
    rows = ofType
    note = `No past orders from that vendor; the range uses all ${itemType} orders.`
  }
  const sources: Source[] = rows.map((r) => ({ file: 'lead_times.csv', location: `row ${r.row}`, quote: project.rawLine('lead_times.csv', r.row) }))
  const days = rows.map((r) => daysBetween(r.values.order_date!, r.values.delivered_date!)).sort((a, b) => a - b)

  if (days.length === 0) {
    return {
      output: { item_type: itemType, based_on_orders: 0, range_days: null, note: 'No past orders of this type: no forecast. A human should ask the vendor.' },
      sources,
      confidence: 0,
      checked_how: 'Plain code: no matching rows in lead_times.csv.',
    }
  }
  let confidence = confidenceFor(days.length)
  if (note) confidence = Math.max(0, confidence - 0.15)
  const range = { earliest: days[0]!, likely: median(days), latest: days[days.length - 1]! }

  // With an item tag (or an order date), turn the range into dates and compare with the PO promise.
  let orderDate = isDate(input.order_date) ? input.order_date : ''
  let promised = ''
  let poNumber = ''
  if (tag) {
    const po = project.readCsv('purchase_orders.csv').rows.find((r) => r.values.item_tag?.toUpperCase() === tag)
    if (po) {
      orderDate = po.values.order_date ?? orderDate
      promised = po.values.promised_delivery ?? ''
      poNumber = po.values.po_number ?? ''
      sources.push({ file: 'purchase_orders.csv', location: `row ${po.row}`, quote: project.rawLine('purchase_orders.csv', po.row) })
    }
  }
  const dates = orderDate ? { earliest: addDays(orderDate, range.earliest), likely: addDays(orderDate, range.likely), latest: addDays(orderDate, range.latest) } : null
  const conflicts: Conflict[] = []
  let promiseVsHistory: string | null = null
  if (dates && promised) {
    if (promised < dates.earliest) {
      promiseVsHistory = 'earlier_than_any_past_order'
      conflicts.push({
        about: tag || itemType,
        between: [`purchase_orders.csv (${poNumber} promise)`, 'lead_time (past orders)'],
        detail: `${poNumber} promises ${promised}, but past orders put delivery between ${dates.earliest} and ${dates.latest} (likely ${dates.likely}).`,
      })
    } else promiseVsHistory = promised > dates.latest ? 'later_than_any_past_order' : 'inside_past_range'
  }

  return {
    output: {
      item_type: itemType,
      item_tag: tag || null,
      vendor: vendor || null,
      based_on_orders: days.length,
      range_days: range,
      order_date: orderDate || null,
      range_dates: dates,
      promised_delivery: promised || null,
      promise_vs_history: promiseVsHistory,
      note: note || null,
    },
    sources,
    confidence,
    conflicts,
    checked_how: `Plain code: ${days.length} past order${days.length === 1 ? '' : 's'} in lead_times.csv (min, median, max days from order to delivery). Confidence ${confidence} because of the number of orders.`,
  }
}
