import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { writeNewFile } from '../src/main/chat/exportFiles'
import { conversationDocx, conversationMarkdown, safeFileName, type ExportData } from '../src/main/chat/exportFormats'
import { QUIZ_WORDS, spreadPassages, type Chunk } from '../src/main/chat/retrieval'
import type { ChatMessage } from '../src/shared/types'

const message = (role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: Math.random().toString(36),
  conversationId: 'c',
  role,
  content,
  createdAt: 0,
  provider: null,
  model: null,
  via: 'text',
  target: 'amber',
  error: null,
  sources: [],
  memoriesUsed: 0,
  attachments: [],
  images: [],
  reasoning: '',
  starred: false,
  parentId: null,
  versionIds: [],
  ...extra,
})

const data: ExportData = {
  conversation: { id: 'c', title: 'Physics revision', createdAt: 0, updatedAt: 0, projectId: null, messageCount: 3, pinnedAt: null, tags: [], archivedAt: null },
  messages: [
    message('user', 'Explain this', { attachments: ['notes.pdf'], images: ['i1'] }),
    message('assistant', '## Newton\nForce is $F = ma$ [S1].\n\n$$\n\\text{Area} \\pi r^2\n$$\n\n| Law | Idea |\n|---|---|\n| First | Inertia |\n\n- one\n- two', {
      sources: [
        { kind: 'doc', path: 'notes.pdf', title: 'notes.pdf', heading: 'p. 3', vault: null },
        { kind: 'web', path: 'https://example.org/a', title: 'Example', heading: null, vault: null, url: 'https://example.org/a' },
      ],
    }),
    message('assistant', '', { error: 'Ollama is not running' }),
  ],
}

describe('chat export', () => {
  it('writes Markdown with who said what, attachments and sources', () => {
    const md = conversationMarkdown(data, Date.UTC(2026, 11, 5))
    expect(md).toContain('# Physics revision')
    expect(md).toContain('*Exported from Amber on 5 December 2026*')
    expect(md).toContain('### You\n\n*Attached: notes.pdf, 1 picture*\n\nExplain this')
    expect(md).toContain('### Amber\n\n## Newton')
    expect(md).toContain('- notes.pdf, p. 3')
    expect(md).toContain('- [Example](https://example.org/a)')
    expect(md).toContain('*No reply: Ollama is not running*')
  })

  it('writes a Word document with the text, a table and links', async () => {
    const zip = unzipSync(new Uint8Array(await conversationDocx(data)))
    const xml = strFromU8(zip['word/document.xml'])
    expect(xml).toContain('Physics revision')
    expect(xml).toContain('Newton')
    expect(xml).toContain('F = ma')
    // Formulas are written as readable text, not LaTeX code.
    expect(xml).toContain('Area π r²')
    expect(xml).not.toContain('\\pi')
    expect(xml).toContain('Inertia')
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('No reply: Ollama is not running')
    expect(strFromU8(zip['word/_rels/document.xml.rels'])).toContain('https://example.org/a')
  })

  it('makes a file name Windows accepts', () => {
    expect(safeFileName('What is 2/3? <test>')).toBe('What is 23 test')
    expect(safeFileName('...')).toBe('Amber chat')
  })
})

describe('quiz passages', () => {
  const chunks: Chunk[] = Array.from({ length: 20 }, (_, i) => ({ documentId: 'd', documentName: 'book.pdf', page: i + 1, location: `p. ${i + 1}`, text: 'x'.repeat(100) }))

  it('recognises quiz requests', () => {
    expect(QUIZ_WORDS.test('Quiz me on chapter 2')).toBe(true)
    expect(QUIZ_WORDS.test('make flashcards')).toBe(true)
    expect(QUIZ_WORDS.test('What is a quilt?')).toBe(false)
  })

  it('spreads passages through the whole document', () => {
    const picked = spreadPassages(chunks, 500)
    expect(picked).toHaveLength(5)
    expect(picked[0].page).toBe(1)
    expect(picked.at(-1)!.page).toBeGreaterThan(15)
  })
})

describe('exporting many chats into a folder', () => {
  it('never replaces a file: the same name gets (2), (3)', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'amber-export-'))
    await writeFile(join(folder, 'Physics.md'), 'mine')
    expect(await writeNewFile(folder, 'Physics', '.md', 'first')).toBe('Physics (2).md')
    expect(await writeNewFile(folder, 'Physics', '.md', 'second')).toBe('Physics (3).md')
    expect(await writeNewFile(folder, 'Maths', '.md', 'third')).toBe('Maths.md')
    expect(await readFile(join(folder, 'Physics.md'), 'utf8')).toBe('mine')
    expect((await readdir(folder)).sort()).toEqual(['Maths.md', 'Physics (2).md', 'Physics (3).md', 'Physics.md'])
  })
})
