import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { newestLeaf, pathShowing, pathTo, versionsOf, type BranchNode } from '../src/main/chat/branches'
import { useDatabaseForTests } from '../src/main/storage/db'

// u1 → a1 → u2 → a2 → u3 → a3, then u1 edited (u1b → a1b), then a2 rewritten (a2b).
const n = (id: string, parentId: string | null, createdAt: number): BranchNode => ({ id, parentId, createdAt })
const tree: BranchNode[] = [
  n('u1', null, 1),
  n('a1', 'u1', 2),
  n('u2', 'a1', 3),
  n('a2', 'u2', 4),
  n('u3', 'a2', 5),
  n('a3', 'u3', 6),
  n('u1b', null, 7),
  n('a1b', 'u1b', 8),
  n('a2b', 'u2', 9),
]

describe('versions of messages', () => {
  it('follow a path back to the first message', () => {
    expect(pathTo(tree, 'a3')).toEqual(['u1', 'a1', 'u2', 'a2', 'u3', 'a3'])
    expect(pathTo(tree, 'a1b')).toEqual(['u1b', 'a1b'])
    expect(pathTo(tree, 'missing')).toEqual([])
  })

  it('list a message with its other versions, oldest first', () => {
    expect(versionsOf(tree, 'u1')).toEqual(['u1', 'u1b'])
    expect(versionsOf(tree, 'u1b')).toEqual(['u1', 'u1b'])
    expect(versionsOf(tree, 'a2')).toEqual(['a2', 'a2b'])
    expect(versionsOf(tree, 'u3')).toEqual(['u3'])
  })

  it('show the newest line through a version', () => {
    expect(newestLeaf(tree, 'u1')).toBe('a2b')
    expect(pathShowing(tree, 'u1')).toEqual(['u1', 'a1', 'u2', 'a2b'])
    expect(pathShowing(tree, 'a2')).toEqual(['u1', 'a1', 'u2', 'a2', 'u3', 'a3'])
    expect(pathShowing(tree, 'u1b')).toEqual(['u1b', 'a1b'])
  })

  it('keep the written order for messages made in the same millisecond', () => {
    const same = [n('x', null, 5), n('y', null, 5), n('z', null, 5)]
    expect(versionsOf(same, 'z')).toEqual(['x', 'y', 'z'])
    expect(newestLeaf([n('p', null, 1), ...same.map((m) => ({ ...m, parentId: 'p' }))], 'p')).toBe('z')
  })
})

describe('the versions migration', () => {
  it('turns each existing chat into one straight line, all shown, in its current order', () => {
    const db = new DatabaseSync(':memory:')
    useDatabaseForTests(db, 13)
    db.prepare("INSERT INTO conversations (id, title, created_at, updated_at) VALUES ('c1', 'Old chat', 0, 0), ('c2', 'Other', 0, 0)").run()
    const add = db.prepare('INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)')
    add.run('m1', 'c1', 'user', 'Hi', 100)
    add.run('m2', 'c1', 'assistant', 'Hello', 200)
    add.run('m3', 'c1', 'user', 'Same time A', 300)
    add.run('m4', 'c1', 'assistant', 'Same time B', 300)
    add.run('o1', 'c2', 'user', 'Elsewhere', 150)
    useDatabaseForTests(db)
    const rows = db.prepare('SELECT id, parent_id AS parentId, on_path AS onPath FROM messages ORDER BY created_at, rowid').all()
    expect(rows).toEqual([
      { id: 'm1', parentId: null, onPath: 1 },
      { id: 'o1', parentId: null, onPath: 1 },
      { id: 'm2', parentId: 'm1', onPath: 1 },
      { id: 'm3', parentId: 'm2', onPath: 1 },
      { id: 'm4', parentId: 'm3', onPath: 1 },
    ])
  })
})
