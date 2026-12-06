// Writes the live monitor's dataset as CSV: docs/dataset/live/po_lines.csv (240 purchase-order
// lines) and docs/dataset/live/site_deliveries.csv (20,000 deliveries, with the planted_issue
// label). Same seed as the app, so the files match what the Live monitor streams.
// Run with: npm run make-live-dataset
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeLiveDataset } from '../src/agent/liveFeed'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'docs', 'dataset', 'live')
mkdirSync(out, { recursive: true })
const csv = (rows: Record<string, unknown>[]): string => {
  const cols = Object.keys(rows[0]!)
  const cell = (v: unknown): string => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n'
}
const { poLines, stream } = makeLiveDataset()
writeFileSync(join(out, 'po_lines.csv'), csv(poLines as unknown as Record<string, unknown>[]))
writeFileSync(join(out, 'site_deliveries.csv'), csv(stream as unknown as Record<string, unknown>[]))
const planted: Record<string, number> = {}
for (const d of stream) planted[d.planted_issue] = (planted[d.planted_issue] ?? 0) + 1
console.log(`Wrote ${poLines.length} PO lines and ${stream.length} deliveries; planted issues: ${JSON.stringify(planted)}`)

// A messy file for trying "Check your own file" (like a real export): other column names, dates
// as dd/mm/yyyy, units inside some quantities, and 40 rows damaged on purpose (blank values, bad
// quantities, bad dates, copied rows). The label column says what is wrong with each row.
{
  const rnd = (() => {
    let a = 99
    return () => ((a = (a * 1103515245 + 12345) % 2147483648) / 2147483648)
  })()
  const rows = stream.slice(0, 1000).map((d) => ({
    'Delivery Date': rnd() < 0.5 ? d.date : `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}/${d.date.slice(0, 4)}`,
    Time: d.time,
    'DN No': d.delivery_note,
    'PO No.': d.po_number,
    Material: d.item,
    Qty: rnd() < 0.3 ? `${d.quantity} ${d.unit}` : String(d.quantity),
    UOM: d.unit,
    Supplier: d.vendor,
    label: d.planted_issue,
  }))
  const pickRow = (): number => 20 + Math.floor(rnd() * 960)
  for (let k = 0; k < 10; k++) {
    const i = pickRow()
    rows[i]!.Qty = ''
    rows[i]!.label = 'missing_value'
  }
  for (let k = 0; k < 10; k++) {
    const i = pickRow()
    rows[i]!.Qty = k % 2 ? '-5' : 'n/a'
    rows[i]!.label = 'bad_quantity'
  }
  for (let k = 0; k < 10; k++) {
    const i = pickRow()
    rows[i]!['Delivery Date'] = k % 2 ? '31/31/2026' : 'next week'
    rows[i]!.label = 'bad_date'
  }
  for (let k = 0; k < 10; k++) {
    const from = pickRow()
    if (rows[from]!.label !== 'none') continue
    // The copy comes after its original, as in a real export.
    rows.splice(from + 1 + Math.floor(rnd() * 30), 0, { ...rows[from]!, label: 'duplicate_row' })
  }
  writeFileSync(join(out, 'test-upload-deliveries.csv'), csv(rows))
  console.log(`Wrote test-upload-deliveries.csv: ${rows.length} rows, ${rows.filter((r) => r.label !== 'none').length} with a labelled problem`)
}
