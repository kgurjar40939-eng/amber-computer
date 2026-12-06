import { describe, expect, it } from 'vitest'
import { isExcluded, parseNote, safeNoteName } from '../src/main/obsidian/chunk'

describe('parseNote', () => {
  it('takes the title from frontmatter and splits on headings', () => {
    const note = parseNote('file.md', '---\ntitle: "My Plan"\ntags: [a]\n---\nIntro text\n\n## Goals\nShip Amber\n\n### Later\nVoice')
    expect(note.title).toBe('My Plan')
    expect(note.chunks).toEqual([
      { heading: null, content: 'Intro text' },
      { heading: 'Goals', content: 'Ship Amber' },
      { heading: 'Later', content: 'Voice' },
    ])
  })

  it('falls back to the file name and ignores # inside code fences', () => {
    const note = parseNote('Daily.md', 'Before\n```bash\n# not a heading\n```\nAfter')
    expect(note.title).toBe('Daily')
    expect(note.chunks).toHaveLength(1)
    expect(note.chunks[0].content).toContain('# not a heading')
  })

  it('splits very long sections into pieces under the limit', () => {
    const paragraph = 'word '.repeat(200).trim()
    const note = parseNote('long.md', Array.from({ length: 10 }, () => paragraph).join('\n\n'))
    expect(note.chunks.length).toBeGreaterThan(1)
    expect(note.chunks.every((c) => c.content.length <= 1500)).toBe(true)
  })

  it('keeps an empty note findable by its title', () => {
    expect(parseNote('Ideas.md', '').chunks).toEqual([{ heading: null, content: 'Ideas' }])
  })
})

describe('isExcluded', () => {
  it('always skips Obsidian config, trash and tool folders', () => {
    expect(isExcluded('.obsidian\\workspace.md', [])).toBe(true)
    expect(isExcluded('notes/.trash/old.md', [])).toBe(true)
    expect(isExcluded('notes/today.md', [])).toBe(false)
  })

  it('applies your exclusions as folder prefixes, case-insensitively', () => {
    expect(isExcluded('Private\\diary.md', ['private'])).toBe(true)
    expect(isExcluded('PrivateNotes/x.md', ['private'])).toBe(false)
    expect(isExcluded('a/b/c.md', ['/a/b/'])).toBe(true)
  })
})

describe('safeNoteName', () => {
  it('removes characters Windows or Obsidian reject', () => {
    expect(safeNoteName('What: is <this>? #tag [[x]]')).toBe('What is this tag x')
    expect(safeNoteName('   ')).toBe('Untitled')
  })
})
