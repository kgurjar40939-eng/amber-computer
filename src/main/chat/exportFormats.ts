import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from 'docx'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { latexToText, prepareMath } from '@shared/math'
import type { ChatMessage, Conversation, SourceRef } from '@shared/types'

// A conversation as Markdown or as a Word document. Pure functions: no files, no windows.

export interface ExportData {
  conversation: Conversation
  messages: ChatMessage[]
}

const dateText = (ms: number): string => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** The messages worth exporting: anything with words in it, or a reply that failed. */
const exported = (messages: ChatMessage[]): ChatMessage[] => messages.filter((m) => m.content.trim() || m.error)

function sourceLine(s: SourceRef): string {
  if (s.kind === 'web') return `${s.title} (${s.url ?? s.path})`
  return s.heading ? `${s.title}, ${s.heading}` : s.title
}

function attachedLine(m: ChatMessage): string | null {
  const parts = [...m.attachments]
  if (m.images.length) parts.push(m.images.length === 1 ? '1 picture' : `${m.images.length} pictures`)
  return parts.length ? `Attached: ${parts.join(', ')}` : null
}

/** A file name Windows accepts, from the chat title. */
export function safeFileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80)
  return clean || 'Amber chat'
}

export function conversationMarkdown({ conversation, messages }: ExportData, exportedAt = Date.now()): string {
  const lines = [`# ${conversation.title}`, '', `*Exported from Amber on ${dateText(exportedAt)}*`, '']
  for (const m of exported(messages)) {
    lines.push(m.role === 'user' ? '### You' : '### Amber', '')
    const attached = m.role === 'user' ? attachedLine(m) : null
    if (attached) lines.push(`*${attached}*`, '')
    if (m.content.trim()) lines.push(m.content.trim(), '')
    else if (m.error) lines.push(`*No reply: ${m.error}*`, '')
    if (m.role === 'assistant' && m.sources.length) {
      lines.push('Sources:')
      for (const s of m.sources) lines.push(s.kind === 'web' ? `- [${s.title}](${s.url ?? s.path})` : `- ${sourceLine(s)}`)
      lines.push('')
    }
  }
  return `${lines.join('\n').trim()}\n`
}

// ---------------------------------------------------------------- Word

/** The parts of a Markdown syntax tree this export reads. */
interface MdNode {
  type: string
  value?: string
  depth?: number
  ordered?: boolean | null
  start?: number | null
  url?: string
  alt?: string | null
  children?: MdNode[]
}

interface RunStyle {
  bold?: boolean
  italics?: boolean
  strike?: boolean
  code?: boolean
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
const parseMarkdown = (text: string): MdNode => parser.parse(prepareMath(text)) as unknown as MdNode

const CODE_FONT = 'Consolas'
const MATH_FONT = 'Cambria Math'
const CITATION = /\s?\[([SW])(\d{1,2})\]/g

/** Plain text with [S1]/[W2] citation tags turned into small raised numbers. */
function textRuns(text: string, style: RunStyle): TextRun[] {
  const base = { bold: style.bold, italics: style.italics, strike: style.strike, font: style.code ? CODE_FONT : undefined }
  if (style.code) return [new TextRun({ ...base, text, shading: { type: ShadingType.CLEAR, fill: 'F1F3F2', color: 'auto' } })]
  const runs: TextRun[] = []
  let last = 0
  for (const match of text.matchAll(CITATION)) {
    if (match.index > last) runs.push(new TextRun({ ...base, text: text.slice(last, match.index) }))
    runs.push(new TextRun({ text: match[2], superScript: true, color: '6F7A74' }))
    last = match.index + match[0].length
  }
  if (last < text.length) runs.push(new TextRun({ ...base, text: text.slice(last) }))
  return runs
}

function inlines(nodes: MdNode[] = [], style: RunStyle = {}): ParagraphChild[] {
  const out: ParagraphChild[] = []
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
      case 'html':
        out.push(...textRuns(node.value ?? '', style))
        break
      case 'strong':
        out.push(...inlines(node.children, { ...style, bold: true }))
        break
      case 'emphasis':
        out.push(...inlines(node.children, { ...style, italics: true }))
        break
      case 'delete':
        out.push(...inlines(node.children, { ...style, strike: true }))
        break
      case 'inlineCode':
        out.push(...textRuns(node.value ?? '', { ...style, code: true }))
        break
      case 'inlineMath':
        out.push(new TextRun({ text: latexToText(node.value ?? ''), font: MATH_FONT }))
        break
      case 'break':
        out.push(new TextRun({ text: '', break: 1 }))
        break
      case 'link': {
        const url = node.url ?? ''
        if (/^(https?:|mailto:)/i.test(url)) {
          const text = plainText(node) || url
          out.push(new ExternalHyperlink({ link: url, children: [new TextRun({ text, style: 'Hyperlink', bold: style.bold, italics: style.italics })] }))
        } else out.push(...inlines(node.children, style))
        break
      }
      case 'image':
        out.push(new TextRun({ text: `[image: ${node.alt || 'untitled'}]`, italics: true }))
        break
      default:
        if (node.children) out.push(...inlines(node.children, style))
        else if (node.value) out.push(...textRuns(node.value, style))
    }
  }
  return out
}

function plainText(node: MdNode): string {
  if (node.value !== undefined) return node.value
  return (node.children ?? []).map(plainText).join('')
}

interface BlockContext {
  /** Left indent in twentieths of a point. */
  indent: number
  italics?: boolean
}

const HEADINGS = [HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]

function blocks(nodes: MdNode[] = [], ctx: BlockContext): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = []
  const indent = ctx.indent ? { left: ctx.indent } : undefined
  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph':
        out.push(new Paragraph({ children: inlines(node.children, { italics: ctx.italics }), indent, spacing: { after: 120 } }))
        break
      case 'heading':
        out.push(new Paragraph({ heading: HEADINGS[Math.min(3, Math.max(0, (node.depth ?? 1) - 1))], children: inlines(node.children), indent }))
        break
      case 'list':
        out.push(...list(node, ctx, 0))
        break
      case 'code':
        for (const line of (node.value ?? '').split('\n')) {
          out.push(
            new Paragraph({
              children: [new TextRun({ text: line || ' ', font: CODE_FONT, size: 19 })],
              shading: { type: ShadingType.CLEAR, fill: 'F1F3F2', color: 'auto' },
              indent,
              spacing: { after: 0 },
            }),
          )
        }
        out.push(new Paragraph({ children: [], spacing: { after: 60 } }))
        break
      case 'math':
        out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: latexToText(node.value ?? ''), font: MATH_FONT })], spacing: { before: 60, after: 120 } }))
        break
      case 'blockquote':
        out.push(...blocks(node.children, { indent: ctx.indent + 567, italics: true }))
        break
      case 'table':
        out.push(table(node))
        out.push(new Paragraph({ children: [], spacing: { after: 60 } }))
        break
      case 'thematicBreak':
        out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC', space: 1 } } }))
        break
      default:
        if (node.children) out.push(...blocks(node.children, ctx))
        else if (node.value) out.push(new Paragraph({ children: textRuns(node.value, {}), indent }))
    }
  }
  return out
}

function list(node: MdNode, ctx: BlockContext, level: number): Paragraph[] {
  const out: Paragraph[] = []
  let number = node.start ?? 1
  for (const item of node.children ?? []) {
    let first = true
    for (const child of item.children ?? []) {
      if (child.type === 'list') {
        out.push(...list(child, ctx, level + 1))
        continue
      }
      const content = child.type === 'paragraph' ? inlines(child.children) : [new TextRun(plainText(child))]
      const left = ctx.indent + 360 * (level + 1)
      if (first && !node.ordered) out.push(new Paragraph({ bullet: { level }, children: content, spacing: { after: 60 } }))
      else if (first) out.push(new Paragraph({ children: [new TextRun(`${number}. `), ...content], indent: { left, hanging: 360 }, spacing: { after: 60 } }))
      else out.push(new Paragraph({ children: content, indent: { left }, spacing: { after: 60 } }))
      first = false
    }
    number += 1
  }
  return out
}

function table(node: MdNode): Table {
  const rows = (node.children ?? []).map(
    (row, r) =>
      new TableRow({
        tableHeader: r === 0,
        children: (row.children ?? []).map(
          (cell) =>
            new TableCell({
              children: [new Paragraph({ children: inlines(cell.children, { bold: r === 0 }) })],
              shading: r === 0 ? { type: ShadingType.CLEAR, fill: 'EEF1EF', color: 'auto' } : undefined,
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
            }),
        ),
      }),
  )
  return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })
}

const label = (text: string): Paragraph =>
  new Paragraph({ children: [new TextRun({ text, bold: true, color: text === 'You' ? '444C47' : '148A47' })], spacing: { before: 280, after: 80 } })

const note = (text: string): Paragraph => new Paragraph({ children: [new TextRun({ text, italics: true, color: '6F7A74', size: 19 })], spacing: { after: 100 } })

export async function conversationDocx({ conversation, messages }: ExportData, exportedAt = Date.now()): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(conversation.title)] }),
    note(`Exported from Amber on ${dateText(exportedAt)}`),
  ]
  for (const m of exported(messages)) {
    children.push(label(m.role === 'user' ? 'You' : 'Amber'))
    if (m.role === 'user') {
      const attached = attachedLine(m)
      if (attached) children.push(note(attached))
      for (const line of m.content.split('\n')) children.push(new Paragraph({ children: [new TextRun(line)], spacing: { after: 80 } }))
      continue
    }
    if (m.content.trim()) children.push(...blocks(parseMarkdown(m.content).children, { indent: 0 }))
    else if (m.error) children.push(note(`No reply: ${m.error}`))
    if (m.sources.length) {
      children.push(new Paragraph({ children: [new TextRun({ text: 'Sources', bold: true, size: 19, color: '6F7A74' })], spacing: { before: 80, after: 40 } }))
      m.sources.forEach((s, i) => {
        const url = s.kind === 'web' ? (s.url ?? s.path) : null
        const text = `${i + 1}. ${s.kind === 'web' ? s.title : sourceLine(s)}`
        children.push(
          new Paragraph({
            children: url
              ? [new TextRun({ text: `${text} `, size: 19 }), new ExternalHyperlink({ link: url, children: [new TextRun({ text: url, style: 'Hyperlink', size: 19 })] })]
              : [new TextRun({ text, size: 19 })],
            spacing: { after: 20 },
          }),
        )
      })
    }
  }
  const doc = new Document({
    creator: 'Amber',
    title: conversation.title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children }],
  })
  return Packer.toBuffer(doc)
}
