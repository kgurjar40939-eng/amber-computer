import type { ToolContext } from '../context'
import type { SpecialistResult } from '../types'
import { deliveryCheck } from './deliveryCheck'
import { leadTime } from './leadTime'
import { scheduleRisk } from './scheduleRisk'
import { specCheck } from './specCheck'

// The specialists the agent can call, with their input and output described for people and the
// model. Shown in the README, the Jobs screen and the MCP server's list_specialists.

export interface SpecialistDef {
  name: string
  kind: 'plain code' | 'AI'
  purpose: string
  input_schema: Record<string, unknown>
  output: string
  run(input: Record<string, unknown>, ctx: ToolContext): SpecialistResult | Promise<SpecialistResult>
}

export const SPECIALISTS: SpecialistDef[] = [
  {
    name: 'schedule_risk',
    kind: 'plain code',
    purpose: 'For each item, compares the promised delivery with the date the schedule needs it and the float of that activity.',
    input_schema: { type: 'object', properties: { item_tags: { type: 'array', items: { type: 'string' }, description: 'Item tags, e.g. ["CH-01", "GEN-01"]' } }, required: ['item_tags'] },
    output: 'items[]: item_tag, po_number, promised_delivery, activity_id, needed_by, float_days, days_late, risk (high | medium | low | unknown), why, confidence; plus the CSV rows used as sources.',
    run: scheduleRisk,
  },
  {
    name: 'lead_time',
    kind: 'plain code',
    purpose: 'Forecasts delivery as an honest range from past orders of the same item type, and compares it with a PO promise.',
    input_schema: {
      type: 'object',
      properties: {
        item_type: { type: 'string', description: 'e.g. "generator", "chiller", "transformer"' },
        vendor: { type: 'string', description: 'Optional: only past orders from this vendor' },
        item_tag: { type: 'string', description: 'Optional: use this item’s PO order date and promise' },
        order_date: { type: 'string', description: 'Optional: YYYY-MM-DD, to turn the range into dates' },
      },
      required: ['item_type'],
    },
    output: 'range_days {earliest, likely, latest}, range_dates, based_on_orders, promised_delivery, promise_vs_history, confidence (lower with few orders). A promise earlier than every past order is recorded as a conflict.',
    run: leadTime,
  },
  {
    name: 'spec_check',
    kind: 'AI',
    purpose: 'Compares a submittal or vendor email with a spec section clause by clause: complies, deviates or missing, with quotes and locations on both sides.',
    input_schema: {
      type: 'object',
      properties: {
        spec: { type: 'string', description: 'The spec file, e.g. "specs/26 24 13 Switchgear.docx"' },
        documents: { type: 'array', items: { type: 'string' }, description: 'Submittal PDFs and/or email files to check' },
        clauses: { type: 'array', items: { type: 'string' }, description: 'Optional: only these clause numbers' },
      },
      required: ['spec', 'documents'],
    },
    output: 'documents[].clauses[]: clause, verdict (complies | deviates | missing | unverified), requirement_quote + location, document_quote + location; totals. Code checks every quote is really in its file; documents that disagree on a clause become conflicts.',
    run: specCheck,
  },
  {
    name: 'delivery_check',
    kind: 'plain code',
    purpose: 'Compares the delivery-note lines read from a site photo (read_photo) with the PO lines.',
    input_schema: {
      type: 'object',
      properties: {
        po_number: { type: 'string', description: 'e.g. "PO-4506"' },
        read_photo_action_id: { type: 'number', description: 'The action id returned by read_photo for the delivery-note photo' },
      },
      required: ['po_number', 'read_photo_action_id'],
    },
    output: 'lines[]: item_tag, ordered, delivered, status (matched | short | extra | unreadable), difference, with the photo line and the PO row as sources; totals.',
    run: deliveryCheck,
  },
]

export const specialistByName = (name: string): SpecialistDef | undefined => SPECIALISTS.find((s) => s.name === name)

/** The registry without the code, for the screen and the MCP server. */
export function describeSpecialists(): Omit<SpecialistDef, 'run'>[] {
  return SPECIALISTS.map(({ run: _run, ...rest }) => rest)
}
