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
