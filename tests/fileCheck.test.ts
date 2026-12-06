import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkDeliveryFile } from '../src/agent/fileCheck'
import { makeLiveDataset } from '../src/agent/liveFeed'

// "Check your own file" on the Live monitor.

const { poLines } = makeLiveDataset()
const check = (name: string, text: string) => checkDeliveryFile(name, new TextEncoder().encode(text), poLines)

describe('check your own file', () => {
  it('finds every labelled problem in the messy sample file, and nothing else', () => {
    const r = checkDeliveryFile('test.csv', new Uint8Array(readFileSync('docs/dataset/live/test-upload-deliveries.csv')), poLines)
    expect(r.rows).toBe(1010)
    expect(r.columns).toMatchObject({ po_number: 'PO No.', item: 'Material', quantity: 'Qty', vendor: 'Supplier', date: 'Delivery Date', delivery_note: 'DN No' })
    expect(r.labelled).toEqual({ agree: 1010, rows: 1010 })
  })

  it('checks a small file with other column names, units in quantities and bad values', () => {
    const line = poLines[0]!
    const csv = [
      'Purchase Order;Description;Qty Delivered;Supplier Name;Received On',
      `${line.po_number};${line.item};5 ${line.unit};${line.vendor};01/12/2026`,
      `PO-9999;${line.item};5;${line.vendor};2026-12-01`,
      `${line.po_number};${line.item};abc;${line.vendor};2026-12-01`,
      `${line.po_number};${line.item};5;${line.vendor};31/31/2026`,
      `${line.po_number};${line.item};5;Someone Else Ltd;2026-12-01`,
    ].join('\n')
    const r = check('small.csv', csv)
    expect(r.rows).toBe(5)
    const issues = r.flagged_rows.map((f) => [f.row, f.flags.map((x) => x.issue).sort()])
    expect(issues).toEqual([
      [3, ['unknown_po']],
      [4, ['bad_quantity']],
      [5, ['bad_date']],
      [6, ['wrong_vendor']],
    ])
    expect(r.csv.split('\n')[0]).toContain('amber_flags')
  })

  it('says clearly when a file has no delivery columns', () => {
    expect(() => check('x.csv', 'name,age\nA,3\n')).toThrow(/No delivery columns/)
  })
})
