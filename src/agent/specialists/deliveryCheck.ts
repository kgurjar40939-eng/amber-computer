import type { ToolContext } from '../context'
import { itemWords } from '../findItem'
import type { Conflict, Source, SpecialistResult } from '../types'

// delivery_check: plain code. Compares the delivery-note lines that read_photo saw with the PO's
// lines: matched, short, extra and unreadable, with sources on both sides (the photo and its
// read_photo action, and the PO rows).

interface PhotoLine {
  line?: string | number
  item_code?: string
  description?: string
  quantity?: number | string | null
  unit?: string
  readable?: boolean
}

const qty = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : NaN
  return Number.isFinite(n) && String(v).trim() !== '' ? n : null
}

export function deliveryCheck(input: Record<string, unknown>, ctx: ToolContext): SpecialistResult {
  const poNumber = typeof input.po_number === 'string' ? input.po_number.trim().toUpperCase() : ''
  const actionId = Number(input.read_photo_action_id)
  if (!poNumber || !Number.isFinite(actionId)) throw new Error('delivery_check needs po_number and read_photo_action_id (the id of an earlier read_photo action)')
  const action = ctx.db.getAction(actionId)
  if (!action || action.name !== 'read_photo' || action.jobId !== ctx.job.id || action.status !== 'done') {
    throw new Error(`Action #${actionId} is not a successful read_photo of this job; call read_photo first and use its action id`)
  }
  const photo = String((action.input as { path?: string }).path ?? '')
  const read = action.output as { po_number?: string; lines?: PhotoLine[] }
  const photoLines = Array.isArray(read.lines) ? read.lines : []

  const poRows = ctx.project.readCsv('purchase_orders.csv').rows.filter((r) => r.values.po_number?.toUpperCase() === poNumber)
  if (poRows.length === 0) throw new Error(`${poNumber} is not in purchase_orders.csv`)

  const sources: Source[] = []
  const conflicts: Conflict[] = []
  const photoSource = (l: PhotoLine): Source => ({
    file: photo,
    location: `line ${l.line ?? '?'} (read_photo action #${actionId})`,
    quote: [l.item_code, l.description, l.quantity].filter((x) => x !== undefined && x !== null && x !== '').join(' '),
  })
  if (read.po_number && read.po_number.toUpperCase() !== poNumber) {
    conflicts.push({ about: `delivery note in ${photo}`, between: [photo, 'purchase_orders.csv'], detail: `The note shows ${read.po_number}, but it was checked against ${poNumber}.` })
  }

  const used = new Set<PhotoLine>()
  const lines = poRows.map((po) => {
    const tag = po.values.item_tag ?? ''
    const ordered = qty(po.values.quantity) ?? 0
    const poSource: Source = { file: 'purchase_orders.csv', location: `row ${po.row}`, quote: ctx.project.rawLine('purchase_orders.csv', po.row) }
    sources.push(poSource)
    // Same item code, or else the description with the most words in common.
    let match = photoLines.find((l) => !used.has(l) && l.item_code?.toUpperCase() === tag.toUpperCase())
    if (!match) {
      const words = itemWords(po.values.item ?? '')
      match = photoLines.find((l) => !used.has(l) && [...itemWords(l.description ?? '')].filter((w) => words.has(w)).length >= Math.min(2, words.size))
    }
    if (!match) return { item_tag: tag, item: po.values.item, ordered, delivered: 0, status: 'short', difference: -ordered, note: 'not on the delivery note', po_source: poSource, photo_source: null }
    used.add(match)
    const delivered = qty(match.quantity)
    const ps = photoSource(match)
    sources.push(ps)
    if (match.readable === false || delivered === null) return { item_tag: tag, item: po.values.item, ordered, delivered: null, status: 'unreadable', difference: null, note: 'quantity could not be read on the photo', po_source: poSource, photo_source: ps }
    const status = delivered === ordered ? 'matched' : delivered < ordered ? 'short' : 'extra'
    return { item_tag: tag, item: po.values.item, ordered, delivered, status, difference: delivered - ordered, note: status === 'matched' ? '' : `${Math.abs(delivered - ordered)} ${delivered < ordered ? 'short' : 'over'}`, po_source: poSource, photo_source: ps }
  })
  const extras = photoLines
    .filter((l) => !used.has(l))
    .map((l) => {
      const ps = photoSource(l)
      sources.push(ps)
      return { item_tag: l.item_code ?? null, item: l.description ?? null, ordered: 0, delivered: qty(l.quantity), status: 'extra', difference: qty(l.quantity), note: 'on the delivery note but not on the PO', po_source: null, photo_source: ps }
    })

  const all = [...lines, ...extras]
  const unreadable = all.filter((l) => l.status === 'unreadable').length
  const confidence = Math.round((0.95 - 0.2 * unreadable - (conflicts.length ? 0.3 : 0)) * 100) / 100
  return {
    output: {
      po_number: poNumber,
      photo,
      lines: all,
      totals: { matched: all.filter((l) => l.status === 'matched').length, short: all.filter((l) => l.status === 'short').length, extra: all.filter((l) => l.status === 'extra').length, unreadable },
    },
    sources,
    confidence: Math.max(0, confidence),
    conflicts,
    checked_how: `Plain code: ${photoLines.length} lines read from the photo by read_photo (action #${actionId}) matched to ${poRows.length} lines of ${poNumber} in purchase_orders.csv by item code, then by description.`,
  }
}
