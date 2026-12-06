import { decodeText, parseDelimited } from '../shared/documentReader'
import { DeliveryChecker, LIVE_ISSUE_LABEL, type LiveDelivery, type LivePoLine } from './liveFeed'

// "Check your own file" on the Live monitor: a CSV (or tab-separated) file of deliveries is read,
// its columns are recognised by name (po / PO No. / purchase order, qty / quantity, supplier /
// vendor…), and every row is checked in plain code: the purchase-order checks of the live monitor
// plus data checks (missing values, bad quantities or dates, duplicate rows, unusual quantities).
// No model is called, so any size of file is checked in seconds and nothing leaves the computer.

export type FileIssue = 'missing_value' | 'bad_quantity' | 'bad_date' | 'duplicate_row' | 'unusual_quantity'

export interface FileCheckRow {
  row: number
  values: Record<string, string>
  flags: { issue: string; label: string; detail: string; source: string }[]
}

export interface FileCheckResult {
  file: string
  rows: number
  /** Which column of the file was used for each field (null when the file has none). */
  columns: Record<string, string | null>
  ignored_columns: string[]
  flagged: number
  by_issue: Record<string, number>
  /** When the file has a planted_issue / label column: rows where the flags agree with it. */
  labelled: { agree: number; rows: number } | null
  /** The flagged rows (at most 2,000, in file order). */
  flagged_rows: FileCheckRow[]
  /** Every flagged row as CSV, for saving. */
  csv: string
}

const FILE_ISSUE_LABEL: Record<FileIssue, string> = {
  missing_value: 'Missing value',
  bad_quantity: 'Quantity not a number',
  bad_date: 'Date not readable',
  duplicate_row: 'Duplicate row',
  unusual_quantity: 'Unusual quantity',
}

/** The names a column may have in a real file, for each field the checks need. */
const SYNONYMS: Record<string, string[]> = {
  po_number: ['po_number', 'po', 'po no', 'po number', 'purchase order', 'purchase order number', 'order no', 'order number', 'po_no', 'po#'],
  item: ['item', 'material', 'description', 'item description', 'product', 'material description', 'goods'],
  quantity: ['quantity', 'qty', 'quantity delivered', 'delivered qty', 'qty delivered', 'received qty', 'amount'],
  unit: ['unit', 'uom', 'units', 'unit of measure'],
  vendor: ['vendor', 'supplier', 'vendor name', 'supplier name', 'company'],
  date: ['date', 'delivery date', 'delivered', 'delivered on', 'received on', 'received date', 'arrival date'],
  time: ['time', 'arrival time'],
  delivery_note: ['delivery_note', 'delivery note', 'dn', 'dn no', 'dn number', 'delivery note no', 'challan', 'challan no', 'note no'],
  gate: ['gate', 'entry gate'],
  label: ['planted_issue', 'label', 'is_problem', 'expected_issue'],
}
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim()

/** Reads a number like "1,200", "389 m" or "₹ 4,500.50"; null when there is none. */
function number(text: string): number | null {
  const m = text.replace(/,/g, '').match(/-?\d+(\.\d+)?/)
  return m ? Number(m[0]) : null
}

/** Reads 2026-12-01, 01/12/2026 or 1 Dec 2026 as YYYY-MM-DD; null when it cannot. */
function date(text: string): string | null {
  const t = text.trim()
  const valid = (y: string, mo: string, d: string): string | null => {
    const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
    const back = new Date(`${iso}T00:00:00Z`)
    return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null
  }
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return valid(m[1]!, m[2]!, m[3]!)
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return valid(m[3]!, m[2]!, m[1]!)
  // Anything else must at least look like "1 Dec 2026".
  if (!/[a-z]{3}/i.test(t) || !/\d/.test(t)) return null
  const parsed = Date.parse(t)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10)
}

export function checkDeliveryFile(name: string, data: Uint8Array, poLines: LivePoLine[]): FileCheckResult {
  const text = decodeText(data)
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const table = parseDelimited(text, delimiter).filter((r) => r.some((c) => c.trim()))
  if (table.length < 2) throw new Error('The file has no rows to check. Use a CSV file with a header row.')
  const header = table[0]!.map((h) => h.trim())

  const columns: Record<string, string | null> = {}
  const index: Record<string, number> = {}
  for (const [field, names] of Object.entries(SYNONYMS)) {
    const i = header.findIndex((h) => names.map(norm).includes(norm(h)))
    columns[field] = i >= 0 ? header[i]! : null
    if (i >= 0) index[field] = i
  }
  if (index.po_number === undefined && index.item === undefined && index.quantity === undefined) {
    throw new Error(`No delivery columns found. The file needs columns such as PO number, item and quantity; it has: ${header.join(', ')}`)
  }
  const used = new Set(Object.values(index))
  const ignored = header.filter((_, i) => !used.has(i))

  const checker = new DeliveryChecker(poLines)
  const get = (row: string[], field: string): string => (index[field] === undefined ? '' : (row[index[field]!] ?? '').trim())
  const rows = table.slice(1)

  // Typical quantity per item in this file, to spot unusual ones.
  const perItem = new Map<string, number[]>()
  for (const r of rows) {
    const q = number(get(r, 'quantity'))
    if (q !== null && q > 0) perItem.set(get(r, 'item'), [...(perItem.get(get(r, 'item')) ?? []), q])
  }
  const median = new Map([...perItem].map(([k, v]) => [k, [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!]))

  const seenRows = new Map<string, number>()
  const out: FileCheckRow[] = []
  const byIssue: Record<string, number> = {}
  let flagged = 0
  let agree = 0
  let labelled = 0
  rows.forEach((r, i) => {
    const rowNo = i + 2
    const flags: FileCheckRow['flags'] = []
    const add = (issue: FileIssue, detail: string, source = `${name} row ${rowNo}`): void => void flags.push({ issue, label: FILE_ISSUE_LABEL[issue], detail, source })

    // The label column is not part of a row's content when looking for copied rows.
    const key = r.filter((_, c) => c !== index.label).map((c) => c.trim()).join('\u0001')
    const earlier = seenRows.get(key)
    if (earlier) add('duplicate_row', `Same as row ${earlier}`, `${name} rows ${earlier} and ${rowNo}`)
    else seenRows.set(key, rowNo)

    const missing = ['po_number', 'item', 'quantity'].filter((f) => index[f] !== undefined && !get(r, f))
    if (missing.length) add('missing_value', `No ${missing.map((f) => f.replace('_', ' ')).join(', ')}`)
    const qText = get(r, 'quantity')
    const q = qText ? number(qText) : null
    if (qText && (q === null || q <= 0)) add('bad_quantity', `"${qText}" is not a quantity above zero`)
    const dText = get(r, 'date')
    const d = dText ? date(dText) : null
    if (dText && !d) add('bad_date', `"${dText}" is not a date`)
    const typical = median.get(get(r, 'item'))
    if (q && typical && (perItem.get(get(r, 'item'))?.length ?? 0) >= 5 && q > typical * 5) add('unusual_quantity', `${q} is more than 5 times the usual ${typical} for this item in the file`)

    // The purchase-order checks, when the row has what they need.
    if (!earlier && get(r, 'po_number') && q && q > 0) {
      const delivery: LiveDelivery = {
        seq: rowNo,
        date: d ?? '2026-12-01',
        time: get(r, 'time'),
        gate: get(r, 'gate'),
        delivery_note: get(r, 'delivery_note') || `row ${rowNo}`,
        po_number: get(r, 'po_number'),
        item: get(r, 'item'),
        quantity: q,
        unit: get(r, 'unit'),
        vendor: get(r, 'vendor'),
        planted_issue: 'none',
      }
      for (const f of checker.check(delivery)) {
        // Without a date or vendor column those two checks mean nothing.
        if ((f.issue === 'late' && !d) || (f.issue === 'wrong_vendor' && index.vendor === undefined)) continue
        flags.push({ ...f, label: LIVE_ISSUE_LABEL[f.issue] })
      }
    }

    if (flags.length) {
      flagged++
      for (const f of flags) byIssue[f.label] = (byIssue[f.label] ?? 0) + 1
      if (out.length < 2000) out.push({ row: rowNo, values: Object.fromEntries(header.map((h, c) => [h, r[c] ?? ''])), flags })
    }
    const label = get(r, 'label')
    if (index.label !== undefined && label) {
      labelled++
      if ((flags.length > 0) === !/^(none|no|false|0|ok)$/i.test(label)) agree++
    }
  })

  const cell = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const csvRows = [[...header, 'row', 'amber_flags', 'amber_details'].map(cell).join(',')]
  for (const f of out) csvRows.push([...header.map((h) => f.values[h] ?? ''), String(f.row), f.flags.map((x) => x.label).join('; '), f.flags.map((x) => x.detail).join('; ')].map(cell).join(','))
  return {
    file: name,
    rows: rows.length,
    columns,
    ignored_columns: ignored,
    flagged,
    by_issue: byIssue,
    labelled: labelled ? { agree, rows: labelled } : null,
    flagged_rows: out,
    csv: csvRows.join('\n') + '\n',
  }
}
