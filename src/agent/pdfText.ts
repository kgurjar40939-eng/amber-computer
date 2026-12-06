import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// PDF text with pdf.js (Apache-2.0), page by page. Moved here from src/main/system/files.ts so the
// agent and the MCP server can read PDFs without Electron. Scanned PDFs without a text layer
// come back empty.

const MAX_PDF_PAGES = 400
const MAX_CHARS = 600_000

interface PdfJs {
  getDocument(options: Record<string, unknown>): { promise: Promise<PdfDocument>; destroy(): Promise<void> }
}
interface PdfDocument {
  numPages: number
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: { str?: string; hasEOL?: boolean }[] }> }>
}

/** Where pdfjs-dist is installed (in the packaged app it lives in app.asar.unpacked). */
function pdfjsRoot(): string {
  const require = createRequire(typeof __filename === 'string' ? __filename : join(process.cwd(), 'index.js'))
  return dirname(require.resolve('pdfjs-dist/package.json')).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
}

export async function readPdf(data: Uint8Array): Promise<{ text: string; pages: number; truncated: boolean; pageTexts: string[] }> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
  const root = pdfjsRoot()
  // In pdf.js 6 the loading task owns cleanup (the document no longer has destroy()).
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    // Character maps and standard fonts let pdf.js read non-Latin or unembedded fonts.
    // pdf.js insists on a trailing "/" (Windows accepts forward slashes in paths).
    cMapUrl: `${join(root, 'cmaps').replace(/\\/g, '/')}/`,
    cMapPacked: true,
    standardFontDataUrl: `${join(root, 'standard_fonts').replace(/\\/g, '/')}/`,
  })
  try {
    const doc = await task.promise
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES)
    const parts: string[] = []
    let length = 0
    for (let n = 1; n <= pages && length < MAX_CHARS; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      const text = content.items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n').trim()
      parts.push(text)
      length += text.length
    }
    const text = parts.join('\n\n').slice(0, MAX_CHARS)
    return { text, pages: doc.numPages, truncated: doc.numPages > pages || length > MAX_CHARS, pageTexts: parts }
  } finally {
    await task.destroy()
  }
}
