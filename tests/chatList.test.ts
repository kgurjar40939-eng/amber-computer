import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applyTag,
  archiveChats,
  chatModels,
  deleteTag,
  filterClauses,
  listConversations,
  listTags,
  MAX_PINNED,
  moveChatsToProject,
  pinChat,
  plainSnippet,
  removeTagFrom,
  renameTag,
  starredReplies,
  starReply,
} from '../src/main/chat/chatList'
import { useDatabaseForTests } from '../src/main/storage/db'

// The Chats page's organising features, run against the real schema in an in-memory database.

let db: DatabaseSync

function chat(id: string, title: string, updatedAt = 1000, projectId: string | null = null): void {
  db.prepare('INSERT INTO conversations (id, title, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?)').run(id, title, updatedAt, updatedAt, projectId)
}

function message(id: string, conversationId: string, role: 'user' | 'assistant', content: string, model: string | null = null): void {
  db.prepare('INSERT INTO messages (id, conversation_id, role, content, created_at, model) VALUES (?, ?, ?, ?, ?, ?)').run(id, conversationId, role, content, Date.now(), model)
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  useDatabaseForTests(db)
})

describe('starred replies', () => {
  it('stars and unstars replies, newest star first, and never your own messages', async () => {
    chat('c1', 'Physics')
    chat('c2', 'Cooking')
    message('u1', 'c1', 'user', 'What is a force?')
    message('a1', 'c1', 'assistant', 'A **force** is a push or a pull [S1].')
    message('a2', 'c2', 'assistant', 'Boil the rice for `12` minutes.')
    starReply('u1', true)
    starReply('a1', true)
    await new Promise((r) => setTimeout(r, 5))
    starReply('a2', true)
    expect(starredReplies().map((r) => [r.conversationTitle, r.snippet])).toEqual([
      ['Cooking', 'Boil the rice for 12 minutes.'],
      ['Physics', 'A force is a push or a pull.'],
    ])
    starReply('a2', false)
    expect(starredReplies().map((r) => r.messageId)).toEqual(['a1'])
  })

  it('makes a short plain-text snippet from Markdown', () => {
    expect(plainSnippet('# Title\n\nSee [the docs](https://x.org) and\n```js\ncode()\n```\nthen $x^2$.')).toBe('Title See the docs and then x^2.')
    expect(plainSnippet('word '.repeat(100), 20)).toBe('word word word word…')
  })
})

describe('pinned chats', () => {
  it('come first, newest pin on top, and stay in that order when other chats are used', () => {
    chat('a', 'Alpha', 1000)
    chat('b', 'Bravo', 3000)
    chat('c', 'Charlie', 2000)
    pinChat('a', true)
    pinChat('c', true)
    expect(listConversations('').map((x) => x.title)).toEqual(['Charlie', 'Alpha', 'Bravo'])
    db.prepare('UPDATE conversations SET updated_at = 9999 WHERE id = ?').run('a')
    expect(listConversations('').map((x) => x.title)).toEqual(['Charlie', 'Alpha', 'Bravo'])
    // Pinning again keeps the original place.
    pinChat('a', true)
    expect(listConversations('').map((x) => x.title)).toEqual(['Charlie', 'Alpha', 'Bravo'])
    pinChat('c', false)
    expect(listConversations('').map((x) => [x.title, x.pinnedAt !== null])).toEqual([
      ['Alpha', true],
      ['Bravo', false],
      ['Charlie', false],
    ])
  })

  it('allows at most ten', () => {
    for (let i = 0; i <= MAX_PINNED; i++) chat(`p${i}`, `Chat ${i}`)
    for (let i = 0; i < MAX_PINNED; i++) pinChat(`p${i}`, true)
    expect(() => pinChat(`p${MAX_PINNED}`, true)).toThrow('You can pin up to 10 chats. Unpin one first.')
    pinChat('p0', false)
    pinChat(`p${MAX_PINNED}`, true)
    expect(listConversations('')[0].title).toBe(`Chat ${MAX_PINNED}`)
    expect(() => pinChat('missing', true)).toThrow('That conversation no longer exists')
  })
})

describe('tags', () => {
  it('tag chats, filter by tag, and treat "physics" and "Physics" as one tag', () => {
    chat('a', 'Forces', 1000)
    chat('b', 'Waves', 2000)
    chat('c', 'Pasta', 3000)
    const physics = applyTag(['a', 'b'], '  Physics ')
    expect(physics.name).toBe('Physics')
    expect(applyTag(['b'], 'physics').id).toBe(physics.id)
    applyTag(['c'], 'Cooking')
    expect(listTags().map((t) => [t.name, t.chatCount])).toEqual([
      ['Cooking', 1],
      ['Physics', 2],
    ])
    expect(listConversations('', { tagId: physics.id }).map((c) => c.title)).toEqual(['Waves', 'Forces'])
    expect(listConversations('waves', { tagId: physics.id }).map((c) => c.title)).toEqual(['Waves'])
    expect(listConversations('').find((c) => c.id === 'a')!.tags).toEqual([{ id: physics.id, name: 'Physics' }])
    removeTagFrom(['a'], physics.id)
    expect(listConversations('', { tagId: physics.id }).map((c) => c.title)).toEqual(['Waves'])
  })

  it('rename and delete tags without touching the chats', () => {
    chat('a', 'Forces')
    const tag = applyTag(['a'], 'Phys')
    const other = applyTag(['a'], 'Job')
    expect(renameTag(tag.id, 'Physics').name).toBe('Physics')
    expect(() => renameTag(tag.id, 'job')).toThrow('There is already a tag called “job”')
    expect(() => applyTag(['a'], '   ')).toThrow('A tag needs a name')
    deleteTag(other.id)
    expect(listTags().map((t) => t.name)).toEqual(['Physics'])
    expect(listConversations('').map((c) => [c.title, c.tags.map((t) => t.name)])).toEqual([['Forces', ['Physics']]])
    // Deleting a chat removes it from its tags.
    db.prepare('DELETE FROM conversations WHERE id = ?').run('a')
    expect(listTags()[0].chatCount).toBe(0)
  })

  it('builds the tag condition only when a tag is chosen', () => {
    expect(filterClauses({}).params).toEqual([])
    expect(filterClauses({ tagId: 't1' }).params).toEqual(['t1'])
  })
})

describe('archive', () => {
  it('hides chats from the main list and unpins them; Archived shows, searches and restores them', () => {
    chat('a', 'Old physics notes', 1000)
    chat('b', 'Shopping list', 2000)
    message('m1', 'a', 'user', 'Newton wrote about gravity')
    pinChat('a', true)
    archiveChats(['a'], true)
    expect(listConversations('').map((c) => c.title)).toEqual(['Shopping list'])
    expect(listConversations('', { archived: true }).map((c) => [c.title, c.pinnedAt])).toEqual([['Old physics notes', null]])
    expect(listConversations('gravity')).toEqual([])
    expect(listConversations('gravity', { archived: true }).map((c) => c.title)).toEqual(['Old physics notes'])
    expect(() => pinChat('a', true)).toThrow('Restore this chat from Archived before pinning it.')
    archiveChats(['a'], false)
    expect(listConversations('').map((c) => c.title)).toEqual(['Shopping list', 'Old physics notes'])
    expect(listConversations('', { archived: true })).toEqual([])
  })

  it('leaves archived chats out unless asked for them', () => {
    expect(filterClauses({}).where).toEqual(['c.archived_at IS NULL'])
    expect(filterClauses({ archived: true }).where).toEqual(['c.archived_at IS NOT NULL'])
  })
})

describe('filters', () => {
  // 15 June 2026, 10:00 local time.
  const now = new Date(2026, 5, 15, 10, 0, 0).getTime()
  const at = (days: number, hour = 9): number => new Date(2026, 5, 15 - days, hour, 0, 0).getTime()
  const titles = (filter: Parameters<typeof listConversations>[1], query = ''): string[] => {
    const { where, params } = filterClauses(filter ?? {}, now)
    const rows = db.prepare(`SELECT c.title FROM conversations c WHERE ${where.join(' AND ')} ORDER BY c.title`).all(...params) as { title: string }[]
    return query ? listConversations(query, filter).map((c) => c.title).sort() : rows.map((r) => r.title)
  }

  beforeEach(() => {
    db.prepare("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Exams', 0, 0)").run()
    chat('today', 'This morning', at(0, 8))
    chat('yesterday-late', 'Last night', at(1, 23), 'p1')
    chat('week', 'Five days ago', at(5))
    chat('month', 'Twenty days ago', at(20))
    chat('old', 'Two months ago', at(60))
    message('r1', 'today', 'assistant', 'Hi', 'qwen2.5:3b')
    message('r2', 'week', 'assistant', 'Hello', 'gemma3:4b')
    message('u3', 'month', 'user', 'See my file')
    db.prepare("UPDATE messages SET attachments = '[\"notes.pdf\"]' WHERE id = 'u3'").run()
    db.prepare("INSERT INTO documents (id, conversation_id, name, kind, unit_count, sections, created_at) VALUES ('d1', 'old', 'a.docx', 'docx', 1, '[]', 0)").run()
    message('u4', 'yesterday-late', 'user', 'Look at this')
    db.prepare("INSERT INTO images (id, message_id, name, mime, data, created_at) VALUES ('i1', 'u4', 'p.png', 'image/png', x'89', 0)").run()
  })

  it('by date: today starts at local midnight, and 7 and 30 days include today', () => {
    expect(titles({ date: 'today' })).toEqual(['This morning'])
    expect(titles({ date: 'week' })).toEqual(['Five days ago', 'Last night', 'This morning'])
    expect(titles({ date: 'month' })).toEqual(['Five days ago', 'Last night', 'This morning', 'Twenty days ago'])
    expect(titles({ date: 'older' })).toEqual(['Two months ago'])
  })

  it('by model, project and attachments', () => {
    expect(titles({ model: 'gemma3:4b' })).toEqual(['Five days ago'])
    expect(titles({ projectId: 'p1' })).toEqual(['Last night'])
    expect(titles({ has: 'documents' })).toEqual(['Twenty days ago', 'Two months ago'])
    expect(titles({ has: 'pictures' })).toEqual(['Last night'])
    expect(chatModels()).toEqual(['gemma3:4b', 'qwen2.5:3b'])
  })

  it('combine with each other and with search', () => {
    expect(titles({ date: 'month', has: 'documents' })).toEqual(['Twenty days ago'])
    // Search goes through listConversations, which uses the real clock, so no date filter here.
    expect(titles({ projectId: 'p1' }, 'look')).toEqual(['Last night'])
    expect(titles({ has: 'pictures' }, 'file')).toEqual([])
    expect(titles({ has: 'documents' }, 'file')).toEqual(['Twenty days ago'])
    expect(titles({ date: 'today', projectId: 'p1' })).toEqual([])
  })
})

describe('moving chats to a project', () => {
  it('moves several chats in and out, and refuses a project that is gone', () => {
    db.prepare("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Exams', 0, 0)").run()
    chat('a', 'One')
    chat('b', 'Two')
    chat('c', 'Three')
    moveChatsToProject(['a', 'b', 'c'], 'p1')
    expect(listConversations('', { projectId: 'p1' }).map((c) => c.title).sort()).toEqual(['One', 'Three', 'Two'])
    moveChatsToProject(['b'], null)
    expect(listConversations('', { projectId: 'p1' }).map((c) => c.title).sort()).toEqual(['One', 'Three'])
    expect(() => moveChatsToProject(['a'], 'missing')).toThrow('That project no longer exists')
  })
})
