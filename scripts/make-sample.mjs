// Builds the whole fictional sample project: resets the CSV/JSON files, then renders
//   specs/26 24 13 Switchgear.docx          (Word, with the docx package)
//   specs/23 64 16 Chillers.pdf             (PDF over three pages, Electron printToPDF)
//   specs/Kestrel submittal SWGR-01.pdf     (vendor submittal PDF, Electron printToPDF)
//   photos/DN-7781 delivery note PO-4506.png (a "photo" of a delivery note, Electron capturePage)
// Run with: npm run make-sample
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { chillerSpec, deliveryNote, switchgearSpec, switchgearSubmittal } from './sample/data.mjs'
import { resetSample } from './reset-sample.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const project = process.env.AMBER_PROJECT ? resolve(process.env.AMBER_PROJECT) : join(root, 'sample-project')
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The switchgear spec as a Word file: parts and articles are headings, clauses are paragraphs. */
async function switchgearDocx() {
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(switchgearSpec.title)] }),
    new Paragraph({ children: [new TextRun({ text: switchgearSpec.intro, italics: true })] }),
  ]
  for (const part of switchgearSpec.parts) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(part.heading)] }))
    for (const article of part.articles) {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(article.heading)] }))
      for (const clause of article.clauses) children.push(new Paragraph({ children: [new TextRun(clause)], indent: { left: 360 } }))
    }
  }
  children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun('END OF SECTION 26 24 13')] }))
  const doc = new Document({ creator: 'Amber Computer sample data', title: switchgearSpec.title, sections: [{ children }] })
  await writeFile(join(project, 'specs', '26 24 13 Switchgear.docx'), await Packer.toBuffer(doc))
}

const PAGE_CSS = `
  body { font: 11pt/1.45 Arial, sans-serif; color: #111; margin: 0; }
  .page { padding: 18mm 18mm 0; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  h1 { font-size: 15pt; margin: 0 0 4mm; } h2 { font-size: 12pt; margin: 6mm 0 2mm; }
  .intro { font-style: italic; color: #444; } p { margin: 0 0 2mm 6mm; }
  table.meta { border-collapse: collapse; margin: 4mm 0; } table.meta td { border: 1px solid #999; padding: 1.5mm 3mm; }
  .foot { margin-top: 10mm; color: #666; font-size: 9pt; }`

function chillerHtml() {
  const pages = chillerSpec.pages.map((articles, i) => {
    const body = articles.map((a) => `<h2>${esc(a.heading)}</h2>${a.clauses.map((c) => `<p>${esc(c)}</p>`).join('')}`).join('')
    const head = i === 0 ? `<h1>${esc(chillerSpec.title)}</h1><p class="intro">${esc(chillerSpec.intro)}</p>` : ''
    return `<div class="page">${head}${body}<p class="foot">Section 23 64 16, page ${i + 1} of ${chillerSpec.pages.length}</p></div>`
  })
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_CSS}</style></head><body>${pages.join('')}</body></html>`
}

function submittalHtml() {
  const meta = `<table class="meta">${switchgearSubmittal.meta.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`
  const pages = switchgearSubmittal.pages.map((sections, i) => {
    const body = sections.map((s) => `<h2>${esc(s.heading)}</h2>${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}`).join('')
    const head = i === 0 ? `<h1>${esc(switchgearSubmittal.title)}</h1>${meta}` : ''
    return `<div class="page">${head}${body}<p class="foot">Kestrel Switchgear Pvt Ltd (fictional), submittal S-001, page ${i + 1} of ${switchgearSubmittal.pages.length}</p></div>`
  })
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_CSS}</style></head><body>${pages.join('')}</body></html>`
}

/** A paper delivery note lying slightly turned on a site table, rendered as a photo. */
function deliveryNoteHtml() {
  const n = deliveryNote
  const rows = n.lines.map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { overflow: hidden; } body { margin: 0; width: 100vw; height: 100vh; background: radial-gradient(circle at 30% 20%, #8a7a62, #5b4c38 70%); display: grid; place-items: center; font-family: 'Courier New', monospace; }
    .paper { width: 800px; padding: 36px 48px; background: #f4efe2; transform: rotate(-2.2deg); box-shadow: 0 18px 40px rgba(0,0,0,.45); color: #1d1d1d; }
    h1 { font: 700 30px Arial, sans-serif; margin: 0 0 4px; letter-spacing: 1px; } .vendor { font: 700 18px Arial, sans-serif; margin-bottom: 18px; }
    .meta { font-size: 17px; line-height: 1.6; margin-bottom: 18px; } table { width: 100%; border-collapse: collapse; font-size: 17px; }
    th, td { border: 1.5px solid #333; padding: 8px 6px; text-align: left; } th { background: #e5dfcf; }
    .sign { margin-top: 34px; font-size: 16px; display: flex; justify-content: space-between; }
    .hand { font: italic 22px 'Segoe Script', 'Comic Sans MS', cursive; color: #1b3a8a; }
    .stamp { position: absolute; right: 90px; top: 120px; border: 3px solid rgba(170,30,30,.7); color: rgba(170,30,30,.75); font: 700 20px Arial; padding: 6px 12px; transform: rotate(-12deg); }
  </style></head><body><div class="paper">
    <h1>DELIVERY NOTE</h1><div class="vendor">${esc(n.vendor)} (fictional)</div>
    <div class="meta">DN No: ${esc(n.number)} &nbsp;&nbsp; Date: ${esc(n.date)}<br>Customer PO: ${esc(n.po)}<br>Deliver to: ${esc(n.site)}<br>Vehicle: ${esc(n.vehicle)}</div>
    <table><tr><th>Line</th><th>Item code</th><th>Description</th><th>Qty</th><th>Unit</th></tr>${rows}</table>
    <div class="sign"><div>Received by: <span class="hand">R. Sen (site stores)</span></div><div>Checked: <span class="hand">✓</span></div></div>
  </div><div class="stamp">RECEIVED 01 DEC 2026</div></body></html>`
}

async function loadHtml(window, html) {
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

app.whenReady().then(async () => {
  try {
    await resetSample()
    await mkdir(join(project, 'specs'), { recursive: true })
    await mkdir(join(project, 'photos'), { recursive: true })
    await switchgearDocx()

    const window = new BrowserWindow({ show: false, width: 1000, height: 800, useContentSize: true, enableLargerThanScreen: true, webPreferences: { sandbox: true, offscreen: true } })
    await loadHtml(window, chillerHtml())
    await writeFile(join(project, 'specs', '23 64 16 Chillers.pdf'), await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true }))
    await loadHtml(window, submittalHtml())
    await writeFile(join(project, 'specs', 'Kestrel submittal SWGR-01.pdf'), await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true }))
    await loadHtml(window, deliveryNoteHtml())
    await new Promise((r) => setTimeout(r, 500))
    const image = await window.webContents.capturePage()
    await writeFile(join(project, 'photos', 'DN-7781 delivery note PO-4506.png'), image.toPNG())
    console.log('Wrote specs/ (1 Word file, 2 PDFs) and photos/ (1 delivery note)')
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  }
  app.quit()
})
