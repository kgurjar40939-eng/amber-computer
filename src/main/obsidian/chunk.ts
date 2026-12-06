// Markdown → searchable chunks. Pure functions, unit tested in tests/obsidian.test.ts.

export interface NoteChunk {
  heading: string | null
  content: string
}

export interface ParsedNote {
  title: string
  chunks: NoteChunk[]
}

const MAX_CHUNK = 1500

function splitFrontmatter(text: string): { meta: Record<string, string>; body: string } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { meta: {}, body: text }
  const meta: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '').trim()
  }
  return { meta, body: text.slice(match[0].length) }
}

/** Splits a long section on paragraph boundaries so each chunk stays under MAX_CHUNK characters. */
function splitLong(text: string): string[] {
  if (text.length <= MAX_CHUNK) return [text]
  const parts: string[] = []
  let current = ''
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length + 2 > MAX_CHUNK) {
      parts.push(current)
      current = ''
    }
    if (paragraph.length > MAX_CHUNK) {
      for (let i = 0; i < paragraph.length; i += MAX_CHUNK) parts.push(paragraph.slice(i, i + MAX_CHUNK))
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph
    }
  }
  if (current) parts.push(current)
  return parts
}

/** Title from frontmatter `title:`, otherwise the file name. Chunks follow the note's headings. */
export function parseNote(fileName: string, text: string): ParsedNote {
  const { meta, body } = splitFrontmatter(text.replace(/^﻿/, ''))
  const title = meta.title || fileName.replace(/\.md$/i, '')
  const chunks: NoteChunk[] = []
  let heading: string | null = null
  let buffer: string[] = []
  let inFence = false
  const flush = (): void => {
    const content = buffer.join('\n').trim()
    if (content) for (const part of splitLong(content)) chunks.push({ heading, content: part })
    buffer = []
  }
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    const h = !inFence ? line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/) : null
    if (h) {
      flush()
      heading = h[2]
    } else {
      buffer.push(line)
    }
  }
  flush()
  // A note with only a title still deserves to be findable.
  if (chunks.length === 0) chunks.push({ heading: null, content: title })
  return { title, chunks }
}

/** Folders that are never indexed: Obsidian's own config, its trash, and common tool folders. */
export const ALWAYS_EXCLUDED = ['.obsidian', '.trash', '.git', 'node_modules']

export function isExcluded(relativePath: string, exclusions: string[]): boolean {
  const parts = relativePath.split(/[\\/]/)
  if (parts.some((p) => ALWAYS_EXCLUDED.includes(p))) return true
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase()
  return exclusions.some((e) => {
    const ex = e.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
    return ex !== '' && (normalized === ex || normalized.startsWith(`${ex}/`))
  })
}

/** A file name that is valid on Windows and inside Obsidian. */
export function safeNoteName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
  return cleaned || 'Untitled'
}
