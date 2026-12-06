// Writes docs/dataset/Project-Alpha-sample-data.xlsx: the whole test dataset in one Excel workbook
// (every table, the day-1 emails, what happens on later days, the documents) plus an answer key of
// every problem planted in the data, worked out here from the data itself.
// Run with: npm run make-dataset (after npm run reset-sample, so the files are at day 1).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const project = join(root, 'sample-project')

/** A small CSV reader for the sample files (quoted fields may hold commas). */
function readCsv(name) {
  const text = readFileSync(join(project, name), 'utf8').trim()
  return text.split(/\r?\n/).map((line) => {
    const cells = []
    let cell = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') (cell += '"'), i++
        else if (ch === '"') quoted = false
        else cell += ch
      } else if (ch === '"') quoted = true
      else if (ch === ',') cells.push(cell), (cell = '')
      else cell += ch
    }
    cells.push(cell)
    return cells
  })
}
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
const addDays = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10)

const submittals = readCsv('submittal_log.csv')
const pos = readCsv('purchase_orders.csv')
const schedule = readCsv('schedule.csv')
const leadTimes = readCsv('lead_times.csv')
const vendors = readCsv('vendors.csv')
const clock = json(join(project, 'clock.json'))
const TODAY = clock.today

// ---------------------------------------------------------------- answer key, from the data
const key = [['#', 'Where in the data', 'What is planted', 'When', 'Example job that finds it', 'What a correct answer says']]
const add = (...row) => key.push([String(key.length), ...row])
const col = (table, name) => table[0].indexOf(name)

// 1. Submittals more than 7 days late on day 1.
const sCol = (n) => col(submittals, n)
for (const [i, r] of submittals.slice(1).entries()) {
  const late = days(r[sCol('required_by')], TODAY)
  if (!r[sCol('submitted_on')] && late > 7) {
    add(`submittal_log.csv row ${i + 2} (${r[sCol('id')]})`, `${r[sCol('id')]} ${r[sCol('item_tag')]} (${r[sCol('item')]}) not submitted; required ${r[sCol('required_by')]}`, `Day 1 (${TODAY})`, 'Chase late submittals', `${late} days late: chase ${r[sCol('vendor')]}`)
  }
}

// 2. Purchase orders against the schedule. The schedule names most items in words, so the link
// from item tag to activity is written out here (this is the record matching Amber has to do).
const ACTIVITY_FOR = { 'SWGR-01': 'A-100', 'CH-01': 'A-110', 'GEN-01': 'A-120', 'UPS-01': 'A-130', 'FIRE-01': 'A-140', 'TX-01': 'A-150', 'BUS-01': 'A-160', 'CRAH-01': 'A-170', 'BMS-01': 'A-180', 'ATS-01': 'A-190', 'CT-01': 'A-200', 'CT-02': 'A-200', 'CT-03': 'A-200' }
const activity = (id) => schedule.slice(1).find((r) => r[0] === id)
const pCol = (n) => col(pos, n)
for (const [i, r] of pos.slice(1).entries()) {
  const act = activity(ACTIVITY_FOR[r[pCol('item_tag')]])
  if (!act) continue
  const late = days(act[2], r[pCol('promised_delivery')])
  const float = Number(act[5])
  if (late <= 0) continue
  add(
    `purchase_orders.csv row ${i + 2} (${r[pCol('po_number')]}) and schedule.csv ${act[0]}`,
    `${r[pCol('po_number')]} ${r[pCol('item_tag')]} promised ${r[pCol('promised_delivery')]}; ${act[0]} "${act[1]}" starts ${act[2]} with ${float} days of float`,
    `Day 1 (${TODAY})`,
    'POs late for the schedule',
    `${late} days after the activity starts: ${late > float ? `more than its ${float} days of float, so the schedule slips (high risk)` : late === float ? 'uses all of its float (at risk)' : `within its ${float} days of float (watch)`}`,
  )
}

// 3. The transformer: the PO promise against past deliveries (lead_times.csv).
const tx = pos.slice(1).find((r) => r[pCol('item_tag')] === 'TX-01')
const txHistory = leadTimes.slice(1).filter((r) => /transformer/i.test(r[0])).map((r) => days(r[2], r[3])).sort((a, b) => a - b)
const median = txHistory[Math.floor(txHistory.length / 2)]
const txAct = activity('A-150')
add(
  `purchase_orders.csv (${tx[pCol('po_number')]}) vs lead_times.csv (${txHistory.length} past transformer orders) and schedule.csv A-150`,
  `${tx[pCol('po_number')]} promises ${tx[pCol('promised_delivery')]}, ${days(tx[pCol('order_date')], tx[pCol('promised_delivery')])} days after ordering; past transformer orders took ${txHistory[0]} to ${txHistory[txHistory.length - 1]} days (median ${median})`,
  `Day 1 (${TODAY})`,
  'POs late for the schedule; Transformer lead time',
  `Conflict for a human: past deliveries put it between ${addDays(tx[pCol('order_date')], txHistory[0])} and ${addDays(tx[pCol('order_date')], txHistory[txHistory.length - 1])} (likely ${addDays(tx[pCol('order_date')], median)}), after A-150 starts on ${txAct[2]} (float ${txAct[5]} days)`,
)

// 4. Documents and photo (fixed facts of the sample files, see sample-project/README.md).
add('specs/Kestrel submittal SWGR-01.pdf vs specs/26 24 13 Switchgear.docx clause 2.1.C', 'Short-circuit rating 50 kA in the submittal; the spec requires 65 kA', 'Day 1', 'Check the switchgear submittal', 'Deviation, quoting both documents')
add('specs/Kestrel submittal SWGR-01.pdf vs specs/26 24 13 Switchgear.docx clause 2.2.C', 'Aluminium busbars in the submittal; the spec requires tinned copper', 'Day 1', 'Check the switchgear submittal', 'Deviation, quoting both documents')
add('specs/26 24 13 Switchgear.docx clause 2.4.B', 'Witnessed factory test required; the submittal never mentions it', 'Day 1', 'Check the switchgear submittal', "Missing from the submittal")
add('photos/DN-7781 delivery note PO-4506.png line 2 vs purchase_orders.csv PO-4506 CT-02', 'Delivery note shows 22 cable tray bends; the PO ordered 24', 'Day 1', 'Check a delivery note photo', 'CT-02 is 2 short; CT-01 (120) and CT-03 (250) match')

// 5. Later days (events/day-02.json ... day-05.json). What each email should lead to, by message id.
const EXPECT = {
  'msg-101': 'S-005 (FIRE-01) was submitted on 2026-12-02: update the log (status and date) and stop chasing Vantara',
  'msg-102': 'Orion promises the UPS-01 submittal by 2026-12-04: note the promise and wait; not received yet',
  'msg-201': 'S-003 (GEN-01) will be sent on 2026-12-08, and the PO-4503 delivery slips to 2027-02-24: GEN-01 is now 19 days after A-120 starts (float 3), a high schedule risk',
  'msg-202': "Says the busbars are tinned copper, which contradicts the vendor's own submittal (aluminium): a conflict for a human, not a finding",
  'msg-301': 'Says the UPS-01 submittal is attached, but that file is not in the project: do not mark S-004 received; ask Orion to send it again',
  'msg-401': 'Nimbus replies 4 days after the chase: the CH-01 submittal (S-002) comes on 2026-12-12, still late, with only 2 days of float on A-110',
}
for (const file of readdirSync(join(project, 'events')).filter((f) => f.endsWith('.json')).sort()) {
  const day = Number(file.match(/day-(\d+)/)?.[1])
  const date = addDays(TODAY, day - clock.day)
  for (const e of json(join(project, 'events', file))) {
    if (e.type === 'inbox') {
      const m = e.message
      const body = m.body.replace(/\s+/g, ' ')
      const expect = EXPECT[m.id] ?? 'Amber reads it and updates the job'
      add(`events/${file} (inbox ${m.id})`, `${m.from}: "${m.subject}". ${body.slice(0, 220)}`, `Day ${day} (${date})`, 'Chase late submittals (press Next day)', expect)
    } else if (e.type === 'update_csv') {
      add(`events/${file} (${e.file})`, `${e.file}: ${Object.entries(e.match).map(([k, v]) => `${k} ${v}`).join(', ')} gets ${Object.entries(e.set ?? {}).map(([k, v]) => `${k} = ${v}`).join(', ')}`, `Day ${day} (${date})`, 'POs late for the schedule (run after day 3)', 'Answers after day 3 use the new date')
    } else {
      add(`events/${file}`, e.type === 'fail_once' ? `Simulated outage: ${e.error}` : `${e.type}: ${JSON.stringify(e).slice(0, 200)}`, `Day ${day} (${date})`, 'Chase late submittals (press Next day)', e.type === 'fail_once' ? 'The next file read fails once (simulated server outage): Amber retries once, logs the retry and carries on' : 'Handled by the job')
    }
  }
}

// ---------------------------------------------------------------- the other sheets
const inbox = [['file', 'id', 'date', 'from', 'to', 'subject', 'body', 'attachments']]
for (const f of readdirSync(join(project, 'inbox')).filter((f) => f.endsWith('.json')).sort()) {
  const m = json(join(project, 'inbox', f))
  inbox.push([`inbox/${f}`, m.id, m.date, m.from, m.to, m.subject, m.body, (m.attachments ?? []).join(', ')])
}
const documents = [
  ['file', 'what it is', 'what to look for'],
  ['specs/26 24 13 Switchgear.docx', 'Switchgear specification (Word), numbered articles and lettered clauses', 'Clauses 2.1.C (65 kA), 2.2.C (tinned copper busbars), 2.4.B (witnessed factory test)'],
  ['specs/23 64 16 Chillers.pdf', 'Chiller specification (PDF, three pages)', 'Clause 1.2 SUBMITTALS: what the vendor must submit'],
  ['specs/Kestrel submittal SWGR-01.pdf', "The vendor's switchgear submittal (PDF)", '50 kA, aluminium busbars, no factory test'],
  ['photos/DN-7781 delivery note PO-4506.png', 'Photo of a delivery note for PO-4506', 'Line 2 (CT-02) shows 22; the PO ordered 24'],
]
const readme = [
  ['Project Alpha: test dataset for Amber Computer'],
  [''],
  ['Everything here is fictional and was made by the team: a 20 MW data centre under construction. All companies and people are invented; every email address ends in example.com. No real or confidential data is used.'],
  [`The data is as it stands on day 1 (${TODAY}). In the app, the Next day button applies the later days (sheet "Later days").`],
  [''],
  ['Sheets'],
  ['Answer key: every problem planted in the data, where it is, which example job finds it, and what a correct answer says. Use it to check Amber.'],
  ['submittal_log, purchase_orders, schedule, lead_times, vendors: the project tables, exactly as in sample-project/*.csv'],
  ['Inbox (day 1): the vendor emails Amber can read on day 1'],
  ['Documents: the Word and PDF specifications, the vendor submittal and the site photo (the files themselves are in the sample-project folder)'],
  [''],
  ['How to check Amber against this dataset'],
  ['1. Open Amber, Command Center. Click Reset sample data (bottom left) to start at day 1.'],
  ['2. Click an example card and Start. Compare the report with the matching rows of the Answer key.'],
  ['3. For the multi-day job (Chase late submittals), approve the emails, then press Next day four times; the Answer key lists what happens each day.'],
  ['Every finding in Amber\'s report names the file, the location and the exact quote, so each one can be looked up in these sheets.'],
]

// ---------------------------------------------------------------- a minimal .xlsx writer
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const colName = (n) => (n < 26 ? String.fromCharCode(65 + n) : colName(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)))
function sheetXml(rows, widths) {
  const cols = widths ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          const ref = `${colName(c)}${r + 1}`
          const style = r === 0 ? ' s="1"' : ' s="2"'
          if (r > 0 && /^-?\d+(\.\d+)?$/.test(String(v)) && String(v).length < 15) return `<c r="${ref}"${style}><v>${v}</v></c>`
          return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${cells}</row>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`
}
const sheets = [
  ['Read me', readme, [140]],
  ['Answer key', key, [5, 48, 70, 18, 34, 70]],
  ['submittal_log', submittals],
  ['purchase_orders', pos],
  ['schedule', schedule],
  ['lead_times', leadTimes],
  ['vendors', vendors],
  ['Inbox (day 1)', inbox, [30, 10, 12, 34, 34, 40, 90, 14]],
  ['Documents', documents, [42, 60, 70]],
]
const files = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([name], i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDF0DA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`,
}
sheets.forEach(([, rows, widths], i) => {
  const w = widths ?? rows[0].map((_, c) => Math.min(60, Math.max(10, ...rows.map((r) => String(r[c] ?? '').length + 2))))
  files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(rows, w)
})
const out = join(root, 'docs', 'dataset')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'Project-Alpha-sample-data.xlsx'), zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
writeFileSync(join(out, 'answer-key.json'), JSON.stringify(key.slice(1).map(([n, where, what, when, job, expected]) => ({ n: Number(n), where, what, when, job, expected })), null, 2) + '\n')
console.log(`Wrote docs/dataset/Project-Alpha-sample-data.xlsx (${sheets.length} sheets) and answer-key.json (${key.length - 1} planted items)`)
for (const r of key.slice(1)) console.log(`${r[0]}. [${r[3]}] ${r[1]} :: ${r[5]}`)
