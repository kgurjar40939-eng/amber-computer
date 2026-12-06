import { readFileSync } from 'node:fs'
import { checkDeliveryFile } from '../../src/agent/fileCheck'
import { makeLiveDataset } from '../../src/agent/liveFeed'
const { poLines } = makeLiveDataset()
for (const f of ['docs/dataset/live/test-upload-deliveries.csv', 'docs/dataset/live/site_deliveries.csv']) {
  const t0 = Date.now()
  const r = checkDeliveryFile(f.split('/').pop()!, new Uint8Array(readFileSync(f)), poLines)
  console.log(`${f}: ${r.rows} rows in ${Date.now() - t0} ms · flagged ${r.flagged} · labels agree ${r.labelled?.agree}/${r.labelled?.rows}`)
  console.log('  columns:', JSON.stringify(r.columns), '| ignored:', r.ignored_columns.join(', '))
  console.log('  by issue:', JSON.stringify(r.by_issue))
  const disagree = r.flagged_rows.filter((x) => (x.values.label ?? x.values.planted_issue) === 'none').slice(0, 4)
  for (const x of disagree) console.log('  flagged but label none: row', x.row, x.flags.map((f) => f.label + ': ' + f.detail).join('; '))
}
