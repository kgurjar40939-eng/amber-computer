import type { Project } from './project'

// Record linking: finds one item across every file, by tag (GEN-01), name ("Diesel generator") or
// alias ("Standby diesel genset"). The schedule names items its own way, so names are compared word
// by word after mapping common construction synonyms to one word (genset = generator). Each match
// says how it was found and how sure it is, so the agent can ask when a match is only "possible".

/** Several words or spellings for the same thing, mapped to one word. Generic, not project data. */
const PHRASES: [RegExp, string][] = [
  [/computer room air handl\w*/g, 'crah'],
  [/building management system/g, 'bms'],
  [/uninterruptible power supply/g, 'ups'],
  [/automatic transfer switch\w*/g, 'ats'],
  [/power distribution units?/g, 'pdu'],
  [/clean agent|gas suppression|fire suppression/g, 'suppression'],
  [/bus ?duct|busway/g, 'busduct'],
  [/air[- ]cooled/g, 'aircooled'],
]
const WORDS: Record<string, string> = {
  genset: 'generator',
  gensets: 'generator',
  dg: 'generator',
  switchboard: 'switchgear',
  swbd: 'switchgear',
  chillers: 'chiller',
  transformers: 'transformer',
  trays: 'tray',
  switches: 'switch',
}
/** Words that say nothing about which item it is. */
const GENERIC = new Set('main system systems unit units set sets type nos no of the and for with install installation lift plant line up data hall level delivery energisation commissioning fit out room x kva kw mva kv mm deg a v'.split(' '))

export function itemWords(text: string): Set<string> {
  let t = text.toLowerCase()
  for (const [pattern, word] of PHRASES) t = t.replace(pattern, ` ${word} `)
  const words = t.match(/[a-z0-9]+/g) ?? []
  return new Set(
    words
      .map((w) => WORDS[w] ?? w)
      .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
      .filter((w) => !GENERIC.has(w) && !/^\d+[a-z]*$/.test(w) && !/^x\d+$/.test(w)),
  )
}

const TAG = /^[A-Z]{2,5}-\d{2}$/i
const ANY_TAG = /\b[A-Z]{2,5}-\d{2}\b/g
/** The files records live in. lead_times.csv is history of item types, not this item, so it is left out. */
const RECORD_FILES = ['submittal_log.csv', 'purchase_orders.csv', 'schedule.csv']
const NAME_COLUMNS = ['item', 'needs_item', 'activity']

export interface ItemMatch {
  file: string
  /** CSV row number (header = row 1) or the email's location. */
  row?: number
  location: string
  match: 'tag' | 'name' | 'possible' | 'vendor'
  score: number
  why: string
  values?: Record<string, string>
}

export interface FindItemResult {
  query: string
  tag: string | null
  names_used: string[]
  matches: ItemMatch[]
}

const hasTag = (text: string, tag: string): boolean => new RegExp(`(^|[^A-Za-z0-9-])${tag}([^A-Za-z0-9-]|$)`, 'i').test(text)

/**
 * How alike two names are: shared words divided by the shorter name's word count (1 = every word of
 * the shorter name appears in the other). One shared word is not enough when both names are longer.
 */
function overlap(a: Set<string>, b: Set<string>): number {
  const shorter = Math.min(a.size, b.size)
  if (shorter === 0) return 0
  let common = 0
  for (const w of a) if (b.has(w)) common++
  if (common < Math.min(2, shorter)) return 0
  return common / shorter
}

export function findItem(project: Project, query: string): FindItemResult {
  const tables = RECORD_FILES.filter((f) => project.exists(f)).map((file) => ({ file, rows: project.readCsv(file).rows }))
  const matches = new Map<string, ItemMatch>()
  const add = (m: ItemMatch): void => {
    const key = `${m.file}#${m.location}`
    const old = matches.get(key)
    if (!old || old.score < m.score) matches.set(key, m)
  }

  // 1. The tag: from the query itself, or from rows whose item name matches the query well.
  let tag: string | null = TAG.test(query.trim()) ? query.trim().toUpperCase() : null
  const queryWords = itemWords(query)
  if (!tag) {
    for (const { rows } of tables) {
      for (const r of rows) {
        const name = r.values.item ?? r.values.needs_item ?? ''
        if (r.values.item_tag && overlap(queryWords, itemWords(name)) >= 0.75) tag = r.values.item_tag.toUpperCase()
      }
      if (tag) break
    }
  }

  // An exact id that is not an item tag (PO-4506, S-004, A-120): rows holding it, and their tag.
  const exact = query.trim().toUpperCase()
  if (!tag) {
    for (const { file, rows } of tables) {
      for (const r of rows) {
        if (!Object.values(r.values).some((v) => v.trim().toUpperCase() === exact)) continue
        add({ file, row: r.row, location: `row ${r.row}`, match: 'tag', score: 1, why: `row contains ${exact}`, values: r.values })
      }
    }
  }

  // 2. Rows that carry the tag, and the names those rows give the item.
  const names = new Set<string>(TAG.test(query.trim()) || matches.size > 0 ? [] : [query])
  const vendors = new Set<string>()
  for (const { file, rows } of tables) {
    for (const r of rows) {
      if (tag && Object.values(r.values).some((v) => hasTag(v, tag!))) {
        add({ file, row: r.row, location: `row ${r.row}`, match: 'tag', score: 1, why: `row contains ${tag}`, values: r.values })
        for (const c of ['item', 'needs_item']) if (r.values[c] && r.values[c] !== tag) names.add(r.values[c])
        if (r.values.vendor) vendors.add(r.values.vendor)
      }
    }
  }

  // 3. Rows that name the item in other words (e.g. the schedule).
  const nameWords = [...names].map((n) => ({ name: n, words: itemWords(n) })).filter((n) => n.words.size > 0)
  for (const { file, rows } of tables) {
    for (const r of rows) {
      // A row tagged as another item is that item, however similar its name.
      const otherTag = Object.values(r.values).some((v) => (v.match(ANY_TAG) ?? []).some((t) => t.toUpperCase() !== tag))
      if (tag && otherTag) continue
      const text = NAME_COLUMNS.map((c) => r.values[c] ?? '').join(' ')
      const rowWords = itemWords(text)
      let best = { score: 0, name: '' }
      for (const n of nameWords) {
        const s = overlap(n.words, rowWords)
        if (s > best.score) best = { score: s, name: n.name }
      }
      if (best.score > 0.5) {
        add({
          file,
          row: r.row,
          location: `row ${r.row}`,
          match: best.score >= 0.75 ? 'name' : 'possible',
          score: Math.round(best.score * 100) / 100,
          why: `"${text.trim()}" matches "${best.name}" (${Math.round(best.score * 100)}% of its words)`,
          values: r.values,
        })
      }
    }
  }

  // 4. The vendor's contact row and emails that mention the tag.
  if (project.exists('vendors.csv')) {
    for (const r of project.readCsv('vendors.csv').rows) {
      if (vendors.has(r.values.vendor ?? '')) add({ file: 'vendors.csv', row: r.row, location: `row ${r.row}`, match: 'vendor', score: 1, why: 'vendor of the item', values: r.values })
    }
  }
  if (tag) {
    for (const m of project.messages('inbox')) {
      if (hasTag(`${m.subject}\n${m.body}`, tag)) add({ file: m.file, location: `message ${m.id}`, match: 'tag', score: 1, why: `email mentions ${tag}: "${m.subject}"` })
    }
  }

  const order = { tag: 0, name: 1, vendor: 2, possible: 3 }
  return {
    query,
    tag,
    names_used: [...names],
    matches: [...matches.values()].sort((a, b) => order[a.match] - order[b.match] || b.score - a.score || a.file.localeCompare(b.file)),
  }
}
