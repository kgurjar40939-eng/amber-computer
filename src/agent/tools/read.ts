import { readFileSync } from 'node:fs'
import { str, type ToolDef } from '../context'
import { readDocument, searchDocuments } from '../documents'
import { findItem } from '../findItem'
import { searchMemory } from '../memory'
import { askJson } from '../text'
import type { Source } from '../types'

// Read-only tools: they run on their own and never change anything.

const MAX_DOCUMENT_CHARS = 8_000

const listFiles: ToolDef = {
  name: 'list_files',
  description: 'Lists the files in the project (specs, CSV records, photos, inbox, outbox, drafts), with sizes.',
  parameters: { type: 'object', properties: { folder: { type: 'string', description: 'Optional folder, e.g. "specs" or "inbox"' } } },
  risk: 'read',
  run: async (args, ctx) => ({ output: { files: ctx.project.listFiles(str(args, 'folder', true)) } }),
}

const readDocumentTool: ToolDef = {
  name: 'read_document',
  description: 'Reads a Word, PDF, Excel, CSV, text or email file and returns its text in parts, each with its real location (page, section, sheet and rows, lines, message).',
  parameters: { type: 'object', properties: { path: { type: 'string', description: 'Project-relative path, e.g. "specs/23 64 16 Chillers.pdf"' } }, required: ['path'] },
  risk: 'read',
  run: async (args, ctx) => {
    const path = str(args, 'path')
    const doc = await readDocument(ctx.project, path)
    const sections: { location: string; text: string }[] = []
    let used = 0
    for (const s of doc.sections) {
      if (used + s.text.length > MAX_DOCUMENT_CHARS) break
      sections.push({ location: s.location, text: s.text })
      used += s.text.length
    }
    const truncated = sections.length < doc.sections.length
    return {
      output: { file: path, kind: doc.kind, parts: doc.unitCount, sections, ...(truncated ? { note: `Showing ${sections.length} of ${doc.sections.length} parts; use search_documents for the rest.` } : {}) },
      sources: sections.slice(0, 3).map((s) => ({ file: path, location: s.location, quote: s.text.slice(0, 80) })),
    }
  },
}

const searchDocumentsTool: ToolDef = {
  name: 'search_documents',
  description: 'Searches the project documents (specs, submittals, CSV records, emails) for passages about a topic. Returns passages with file and location.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' }, paths: { type: 'array', items: { type: 'string' }, description: 'Optional: only these files' } },
    required: ['query'],
  },
  risk: 'read',
  run: async (args, ctx) => {
    const paths = Array.isArray(args.paths) ? args.paths.filter((p): p is string => typeof p === 'string') : undefined
    const passages = await searchDocuments(ctx.project, str(args, 'query'), paths)
    return { output: { passages }, sources: passages.map((p) => ({ file: p.file, location: p.location, quote: p.text.slice(0, 80) })) }
  },
}

type Op = 'eq' | 'ne' | 'contains' | 'lt' | 'lte' | 'gt' | 'gte' | 'empty' | 'not_empty'
interface Condition {
  column: string
  op: Op
  value?: string
}

/** One filter: dates and text compare as text (ISO dates sort correctly), numbers as numbers. */
function test(value: string, c: Condition): boolean {
  const v = value.trim()
  const w = (c.value ?? '').trim()
  const numeric = v !== '' && w !== '' && !Number.isNaN(Number(v)) && !Number.isNaN(Number(w))
  const cmp = numeric ? Number(v) - Number(w) : v.localeCompare(w)
  switch (c.op) {
    case 'eq':
      return v.toLowerCase() === w.toLowerCase()
    case 'ne':
      return v.toLowerCase() !== w.toLowerCase()
    case 'contains':
      return v.toLowerCase().includes(w.toLowerCase())
    case 'lt':
      return v !== '' && cmp < 0
    case 'lte':
      return v !== '' && cmp <= 0
    case 'gt':
      return v !== '' && cmp > 0
    case 'gte':
      return v !== '' && cmp >= 0
    case 'empty':
      return v === ''
    case 'not_empty':
      return v !== ''
  }
}

const queryCsv: ToolDef = {
  name: 'query_csv',
  description:
    'Filters the rows of a CSV file. Each row comes back with its row number (the header is row 1). Dates are YYYY-MM-DD and compare correctly as text. Example: where [{"column":"status","op":"ne","value":"Approved"},{"column":"required_by","op":"lt","value":"2026-11-24"}].',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'e.g. "submittal_log.csv"' },
      where: {
        type: 'array',
        items: {
          type: 'object',
          properties: { column: { type: 'string' }, op: { type: 'string', enum: ['eq', 'ne', 'contains', 'lt', 'lte', 'gt', 'gte', 'empty', 'not_empty'] }, value: { type: 'string' } },
          required: ['column', 'op'],
        },
      },
      columns: { type: 'array', items: { type: 'string' }, description: 'Optional: only these columns' },
    },
    required: ['file'],
  },
  risk: 'read',
  run: async (args, ctx) => {
    const file = str(args, 'file')
    const { header, rows } = ctx.project.readCsv(file)
    const where = (Array.isArray(args.where) ? args.where : []) as Condition[]
    for (const c of where) if (!header.includes(c.column)) throw new Error(`${file} has no column "${c.column}". Columns: ${header.join(', ')}`)
    const columns = Array.isArray(args.columns) ? (args.columns as string[]).filter((c) => header.includes(c)) : header
    const matched = rows.filter((r) => where.every((c) => test(r.values[c.column] ?? '', c)))
    return {
      output: { file, columns: header, total: matched.length, rows: matched.slice(0, 60).map((r) => ({ row: r.row, ...Object.fromEntries(columns.map((c) => [c, r.values[c] ?? ''])) })) },
      sources: matched.slice(0, 20).map((r) => ({ file, location: `row ${r.row}`, quote: ctx.project.rawLine(file, r.row) })),
    }
  },
}

const readInbox: ToolDef = {
  name: 'read_inbox',
  description: 'Reads the project mailbox (or outbox / drafts): messages on or after a date, oldest first, each with its file and whether its attachments exist.',
  parameters: {
    type: 'object',
    properties: { since: { type: 'string', description: 'Optional YYYY-MM-DD' }, folder: { type: 'string', enum: ['inbox', 'outbox', 'drafts'] } },
  },
  risk: 'read',
  run: async (args, ctx) => {
    const since = str(args, 'since', true)
    const folder = (['inbox', 'outbox', 'drafts'].includes(String(args.folder)) ? args.folder : 'inbox') as 'inbox' | 'outbox' | 'drafts'
    const messages = ctx.project
      .messages(folder)
      .filter((m) => !since || m.date >= since)
      .map((m) => {
        const attachments = m.attachments.map((a) => ({ path: a, exists: ctx.project.exists(a) }))
        const missing = attachments.filter((a) => !a.exists).map((a) => a.path)
        // Saying "attached" does not make it received: flag attachments that are not in the project.
        return { ...m, attachments, ...(missing.length ? { warning: `Attachment not received (not in the project): ${missing.join(', ')}` } : {}) }
      })
    return { output: { folder, today: ctx.today, messages }, sources: messages.map((m) => ({ file: m.file, location: `message ${m.id}`, quote: m.subject })) }
  },
}

const readPhoto: ToolDef = {
  name: 'read_photo',
  description:
    'Reads a site photo (delivery note, label, damage) with the vision model and returns what it shows as JSON, e.g. delivery-note lines with quantities. Anything unreadable is marked unreadable, never guessed. The result has an action_id for delivery_check.',
  parameters: { type: 'object', properties: { path: { type: 'string', description: 'e.g. "photos/DN-7781 delivery note PO-4506.png"' }, question: { type: 'string' } }, required: ['path'] },
  risk: 'read',
  run: async (args, ctx) => {
    const path = str(args, 'path')
    const full = ctx.project.resolve(path)
    const mime = /\.png$/i.test(path) ? 'image/png' : /\.webp$/i.test(path) ? 'image/webp' : 'image/jpeg'
    const data = readFileSync(full).toString('base64')
    const answer = await askJson(ctx.model, [
      {
        role: 'user',
        content: `Read this construction site photo. ${str(args, 'question', true)}
Reply with JSON only: {"document_type":"delivery note | label | other","document_number":"","po_number":"","date":"","vendor":"","lines":[{"line":1,"item_code":"","description":"","quantity":0,"unit":"","readable":true}],"other_text":"","unreadable":["parts you could not read"]}
Copy text exactly as printed. If a value cannot be read with certainty, set "readable": false and "quantity": null for that line and list it under "unreadable". Never guess.`,
        images: [{ mime, data }],
      },
    ])
    const value = answer.value as Record<string, unknown>
    const lines = Array.isArray(value.lines) ? (value.lines as Record<string, unknown>[]) : []
    const sources: Source[] = lines.map((l) => ({ file: path, location: `line ${String(l.line ?? '?')}`, quote: [l.item_code, l.description, l.quantity].filter((x) => x !== undefined && x !== null && x !== '').join(' ') }))
    return { output: { ...value, photo: path }, sources, usage: answer.usage }
  },
}

const findItemTool: ToolDef = {
  name: 'find_item',
  description:
    'Finds one item across every record (submittal log, purchase orders, schedule, vendors, emails) by tag (GEN-01), name or alias. The schedule often names items in its own words; matches say how they were found: tag, name, vendor, or "possible" (confirm before relying on it).',
  parameters: { type: 'object', properties: { query: { type: 'string', description: 'A tag, name or alias, e.g. "GEN-01" or "Standby diesel genset"' } }, required: ['query'] },
  risk: 'read',
  run: async (args, ctx) => {
    const result = findItem(ctx.project, str(args, 'query'))
    return {
      output: result,
      sources: result.matches.filter((m) => m.row !== undefined).map((m) => ({ file: m.file, location: m.location, quote: ctx.project.rawLine(m.file, m.row!) })),
    }
  },
}

const recall: ToolDef = {
  name: 'recall',
  description: 'Searches project memory: facts saved by earlier jobs, each with its source. They are background, not new findings; cite them as file "memory", location "fact #id".',
  parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  risk: 'read',
  run: async (args, ctx) => {
    const facts = searchMemory(ctx.db, str(args, 'query'))
    for (const f of facts) if (!ctx.job.memoryUsed.includes(f.id)) ctx.job.memoryUsed.push(f.id)
    return { output: { facts: facts.map((f) => ({ id: f.id, fact: f.fact, source: f.source, from_memory: true })) } }
  },
}

const getToday: ToolDef = {
  name: 'get_today',
  description: "Returns the project's simulated date (the only calendar that counts).",
  parameters: { type: 'object', properties: {} },
  risk: 'read',
  run: async (_args, ctx) => ({ output: ctx.project.today() }),
}

export const READ_TOOLS: ToolDef[] = [listFiles, readDocumentTool, searchDocumentsTool, queryCsv, readInbox, readPhoto, findItemTool, recall, getToday]
