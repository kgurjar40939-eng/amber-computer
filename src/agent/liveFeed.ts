// The live monitor's dataset and checks. A simulated stream of site-gate deliveries on a separate
// set of bulk-material purchase orders (cable, conduit, rebar, concrete, tiles…), made by a seeded
// generator so it is the same on every computer. About 7% of deliveries have a problem planted in
// them, and each row carries that label (like a fraud label in a payments dataset), so the
// monitor's flags can be compared with the truth. The checks are plain code: no model is called.

export interface LivePoLine {
  po_number: string
  line: number
  item: string
  unit: string
  quantity: number
  vendor: string
  promised: string
}

export interface LiveDelivery {
  seq: number
  date: string
  time: string
  gate: string
  delivery_note: string
  po_number: string
  item: string
  quantity: number
  unit: string
  vendor: string
  /** The problem planted in this row, or "none" (the label to check the monitor against). */
  planted_issue: string
}

export interface LiveFlag {
  issue: 'unknown_po' | 'item_not_on_po' | 'wrong_vendor' | 'over_delivery' | 'duplicate_note' | 'late'
  detail: string
  /** Where the check looked: the PO line it compared with, or the earlier delivery note. */
  source: string
}

const MATERIALS: [string, string, number][] = [
  ['Power cable 4C x 240 sq mm', 'm', 2400],
  ['Control cable 12C x 1.5 sq mm', 'm', 3000],
  ['Cable tray 300 mm ladder', 'pcs', 420],
  ['PVC conduit 25 mm', 'pcs', 3200],
  ['Rebar 16 mm', 't', 120],
  ['Ready-mix concrete M30', 'm3', 640],
  ['Cement OPC 53, 50 kg bags', 'bags', 8000],
  ['Blockwork 200 mm', 'pcs', 20000],
  ['Gypsum board 12.5 mm', 'm2', 5200],
  ['Raised floor panel 600 x 600', 'pcs', 3100],
  ['Raised floor pedestal', 'pcs', 6400],
  ['LED light fitting 40 W', 'pcs', 950],
  ['Cable gland 32 mm', 'pcs', 4200],
  ['Earthing strip 25 x 3 mm', 'm', 1600],
  ['Chilled water pipe DN150', 'm', 820],
  ['Pipe insulation 50 mm', 'm2', 1250],
  ['Server rack 42U', 'pcs', 220],
  ['Fire alarm smoke detector', 'pcs', 720],
  ['Fire sealant cartridge', 'pcs', 520],
  ['CCTV dome camera', 'pcs', 160],
  ['Access control reader', 'pcs', 120],
  ['Anchor bolt M16', 'pcs', 8000],
  ['Epoxy floor paint', 'l', 2000],
  ['Ceiling tile 600 x 600', 'pcs', 2600],
]
const VENDORS = [
  'Brightline Cables',
  'Ironfield Steel',
  'Ashgrove Concrete',
  'Northbay Building Supplies',
  'Lumen Electricals',
  'Polar Air Systems',
  'Vantara Fire Systems',
  'Corvid Controls',
  'Meridian Busway',
  'Stonecrest Interiors',
  'Rackline Data Systems',
  'Kestrel Switchgear Pvt Ltd',
]

/** A small seeded random generator (mulberry32): the same numbers on every computer. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const addDays = (date: string, n: number): string => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10)

/** 120 purchase orders with two lines each, and a stream of deliveries against them. */
export function makeLiveDataset(deliveries = 20_000, seed = 2026): { poLines: LivePoLine[]; stream: LiveDelivery[] } {
  const rnd = random(seed)
  const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)]!
  // About 100 deliveries a day, so the stream covers this many days; promised dates spread over it.
  const span = Math.ceil(deliveries / 100) + 30
  const poLines: LivePoLine[] = []
  for (let po = 0; po < 120; po++) {
    const vendor = VENDORS[po % VENDORS.length]!
    const promised = addDays('2026-12-01', 10 + Math.floor(rnd() * span))
    for (let line = 1; line <= 2; line++) {
      const [item, unit, typical] = MATERIALS[(po * 2 + line + Math.floor(po / 7)) % MATERIALS.length]!
      poLines.push({ po_number: `PO-${5001 + po}`, line, item, unit, quantity: Math.max(1, Math.round(typical * (0.5 + rnd()))), vendor, promised })
    }
  }
  const owed = new Map<string, number>()
  const graceEnd = new Map(poLines.map((l) => [l, addDays(l.promised, 7)] as const))
  let openOn = ''
  let open: LivePoLine[] = []
  let overdue: LivePoLine[] = []
  const stream: LiveDelivery[] = []
  const notes: string[] = []
  let date = '2026-12-01'
  let minutes = 7 * 60
  for (let seq = 1; seq <= deliveries; seq++) {
    minutes += 2 + Math.floor(rnd() * 9)
    if (minutes > 18 * 60) {
      date = addDays(date, 1)
      minutes = 7 * 60 + Math.floor(rnd() * 20)
    }
    // Normal deliveries are for lines still open (promised no more than a week ago); worked out once a day.
    if (openOn !== date) {
      openOn = date
      open = poLines.filter((l) => graceEnd.get(l)! >= date)
      overdue = poLines.filter((l) => graceEnd.get(l)! < date)
    }
    const line = pick(open.length ? open : poLines)
    const key = (l: LivePoLine): string => `${l.po_number}#${l.line}`
    const remaining = (l: LivePoLine): number => owed.get(key(l)) ?? l.quantity
    const take = (l: LivePoLine, q: number): void => {
      const left = remaining(l) - q
      owed.set(key(l), left <= 0 ? l.quantity : left) // a completed line starts a new call-off
    }
    let quantity = Math.min(remaining(line), Math.max(1, Math.round(line.quantity * (0.04 + rnd() * 0.08))))
    const row: LiveDelivery = {
      seq,
      date,
      time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      gate: pick(['Gate 1', 'Gate 2', 'Gate 3']),
      delivery_note: `DN-${90000 + seq}`,
      po_number: line.po_number,
      item: line.item,
      quantity,
      unit: line.unit,
      vendor: line.vendor,
      planted_issue: 'none',
    }
    const r = rnd()
    if (r < 0.015) {
      row.po_number = `PO-${7001 + Math.floor(rnd() * 900)}`
      row.planted_issue = 'unknown_po'
    } else if (r < 0.025) {
      const other = MATERIALS.find(([m]) => !poLines.some((l) => l.po_number === line.po_number && l.item === m))!
      row.item = other[0]
      row.unit = other[1]
      row.planted_issue = 'item_not_on_po'
    } else if (r < 0.035) {
      row.vendor = pick(VENDORS.filter((v) => v !== line.vendor))
      row.planted_issue = 'wrong_vendor'
    } else if (r < 0.05) {
      row.quantity = quantity = remaining(line) + Math.max(1, Math.round(line.quantity * 0.1))
      owed.set(key(line), line.quantity)
      row.planted_issue = 'over_delivery'
    } else if (r < 0.06 && notes.length > 20) {
      row.delivery_note = pick(notes.slice(-200))
      row.planted_issue = 'duplicate_note'
    } else if (r < 0.07 && overdue.length) {
      // A line whose promised date passed more than a week ago finally delivers.
      const late = pick(overdue)
      row.po_number = late.po_number
      row.item = late.item
      row.unit = late.unit
      row.vendor = late.vendor
      row.quantity = quantity = Math.min(remaining(late), Math.max(1, Math.round(late.quantity * 0.05)))
      take(late, quantity)
      row.planted_issue = 'late'
    } else {
      take(line, quantity)
    }
    if (row.planted_issue !== 'duplicate_note') notes.push(row.delivery_note)
    stream.push(row)
  }
  return { poLines, stream }
}

/** Checks one delivery against the PO lines and what has arrived before it. Plain code. */
export class DeliveryChecker {
  private readonly byPo = new Map<string, LivePoLine[]>()
  private readonly received = new Map<string, number>()
  private readonly seenNotes = new Map<string, number>()

  constructor(poLines: LivePoLine[]) {
    for (const l of poLines) this.byPo.set(l.po_number, [...(this.byPo.get(l.po_number) ?? []), l])
  }

  check(d: LiveDelivery): LiveFlag[] {
    const flags: LiveFlag[] = []
    const earlier = this.seenNotes.get(d.delivery_note)
    if (earlier !== undefined) {
      flags.push({ issue: 'duplicate_note', detail: `${d.delivery_note} was already used by delivery #${earlier}`, source: `delivery #${earlier}` })
      return flags
    }
    this.seenNotes.set(d.delivery_note, d.seq)
    const lines = this.byPo.get(d.po_number)
    if (!lines) {
      flags.push({ issue: 'unknown_po', detail: `${d.po_number} is not in the purchase orders`, source: 'live PO lines (120 POs)' })
      return flags
    }
    const line = lines.find((l) => l.item === d.item)
    if (!line) {
      flags.push({ issue: 'item_not_on_po', detail: `"${d.item}" is not on ${d.po_number} (it orders ${lines.map((l) => l.item).join(' and ')})`, source: `${d.po_number} lines ${lines.map((l) => l.line).join(', ')}` })
      return flags
    }
    const source = `${line.po_number} line ${line.line}: ${line.quantity} ${line.unit} ${line.item}, ${line.vendor}, promised ${line.promised}`
    if (d.vendor !== line.vendor) flags.push({ issue: 'wrong_vendor', detail: `Delivered by ${d.vendor}; the PO is with ${line.vendor}`, source })
    const key = `${line.po_number}#${line.line}`
    const before = this.received.get(key) ?? 0
    if (d.vendor === line.vendor) {
      if (before + d.quantity > line.quantity) {
        flags.push({ issue: 'over_delivery', detail: `${before + d.quantity} ${line.unit} received in total; the PO ordered ${line.quantity}`, source })
        this.received.set(key, 0)
      } else this.received.set(key, before + d.quantity >= line.quantity ? 0 : before + d.quantity)
    }
    const lateBy = Math.round((Date.parse(d.date) - Date.parse(line.promised)) / 86_400_000)
    if (lateBy > 7) flags.push({ issue: 'late', detail: `Arrived ${lateBy} days after the promised ${line.promised}`, source })
    return flags
  }
}

export const LIVE_ISSUE_LABEL: Record<LiveFlag['issue'], string> = {
  unknown_po: 'Unknown PO',
  item_not_on_po: 'Item not on the PO',
  wrong_vendor: 'Wrong vendor',
  over_delivery: 'More than ordered',
  duplicate_note: 'Duplicate delivery note',
  late: 'Very late',
}
