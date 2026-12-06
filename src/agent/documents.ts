import { readFileSync, statSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { extractFromBytes, type XmlDocument } from '../shared/documentReader'
import type { DocumentSection, ExtractedDocument } from '../shared/types'
import { chunkSection, retrievePassages, type Chunk } from '../main/chat/retrieval'
import { readPdf } from './pdfText'
import type { Project } from './project'

// Reads project files with the shared document reader (Word, PDF, Excel, CSV, text) and keeps each
// part's real location: "p. 2" for a PDF page, "section “2.1 RATINGS”" for Word, "rows 2–9" for a
// CSV, "message msg-202" for an email. Results are cached until the file changes.

const IMAGE = /\.(png|jpe?g|webp)$/i
const parseXml = (text: string): XmlDocument => new DOMParser().parseFromString(text, 'application/xml') as unknown as XmlDocument

const cache = new Map<string, { mtime: number; doc: ExtractedDocument }>()

/** An email file shown as text, so it can be searched and quoted like any document. */
function emailDocument(raw: string): ExtractedDocument {
  const m = JSON.parse(raw) as { id: string; date: string; from: string; to: string; subject: string; body: string; attachments?: string[] }
  const attachments = m.attachments?.length ? `\nAttachments: ${m.attachments.join(', ')}` : ''
  const text = `From: ${m.from}\nTo: ${m.to}\nDate: ${m.date}\nSubject: ${m.subject}${attachments}\n\n${m.body}`
  return { kind: 'text', unitCount: 1, sections: [{ page: 1, location: `message ${m.id}`, text }] }
}

export async function readDocument(project: Project, path: string): Promise<ExtractedDocument> {
  const full = project.resolve(path)
  if (IMAGE.test(full)) throw new Error(`${path} is a photo: use read_photo to read it`)
  const mtime = statSync(full).mtimeMs
  const hit = cache.get(full)
  if (hit && hit.mtime === mtime) return hit.doc
  const data = new Uint8Array(readFileSync(full))
  const rel = project.rel(full)
  let doc: ExtractedDocument
  if (/^(inbox|outbox|drafts)\/.+\.json$/.test(rel)) {
    doc = emailDocument(new TextDecoder().decode(data))
  } else {
    doc = await extractFromBytes(rel, data, {
      parseXml,
      readPdf: async () => {
        const pdf = await readPdf(data)
        const sections: DocumentSection[] = pdf.pageTexts.map((text, i) => ({ page: i + 1, location: `p. ${i + 1}`, text })).filter((s) => s.text.trim())
        return { kind: 'pdf', unitCount: pdf.pages, sections }
      },
    })
  }
  cache.set(full, { mtime, doc })
  return doc
}

/** All extracted text of a file, plus its raw text for text formats (used by the truth checks). */
export async function documentText(project: Project, path: string): Promise<string> {
  const doc = await readDocument(project, path)
  const extracted = doc.sections.map((s) => s.text).join('\n')
  const raw = /\.(csv|txt|md|json)$/i.test(path) ? readFileSync(project.resolve(path), 'utf8') : ''
  return `${extracted}\n${raw}`
}

/** Files that search_documents looks through: everything readable except photos. */
function searchableFiles(project: Project): string[] {
  return project
    .listFiles()
    .map((f) => f.path)
    .filter((p) => !IMAGE.test(p) && /\.(pdf|docx|xlsx|pptx|csv|txt|md|json)$/i.test(p) && p !== 'clock.json')
}

/** Passage search (BM25, retrieval.ts) over the project's documents. */
export async function searchDocuments(project: Project, query: string, paths?: string[]): Promise<{ file: string; location: string; text: string; score: number }[]> {
  const chunks: Chunk[] = []
  for (const file of paths?.length ? paths : searchableFiles(project)) {
    try {
      const doc = await readDocument(project, file)
      for (const section of doc.sections) {
        for (const text of chunkSection(section.text)) chunks.push({ documentId: file, documentName: file, page: section.page, location: section.location, text })
      }
    } catch {
      // Unreadable files are skipped; read_document reports their errors.
    }
  }
  return retrievePassages(query, chunks, { maxChunks: 8, maxChars: 6000 }).map((c) => ({ file: c.documentName, location: c.location, text: c.text, score: Math.round(c.score * 100) / 100 }))
}
