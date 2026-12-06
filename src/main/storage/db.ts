import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import type { Diagnostics } from '@shared/types'

let db: DatabaseSync | null = null
let openError: string | null = null

/**
 * Each entry runs once, in order, inside a transaction. Never edit an entry that has
 * shipped; add a new one instead.
 */
const MIGRATIONS: string[] = [
  // 1 — Phase 2: the migration table itself.
  `CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  // 2 — Phase 3: conversations and messages with full-text search.
  `CREATE TABLE conversations (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE messages (
     id TEXT PRIMARY KEY,
     conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
     content TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     provider TEXT,
     model TEXT,
     via TEXT NOT NULL DEFAULT 'text',
     target TEXT NOT NULL DEFAULT 'amber',
     error TEXT,
     sources TEXT NOT NULL DEFAULT '[]',
     memories_used INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX messages_by_conversation ON messages(conversation_id, created_at);
   CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='rowid');
   CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
     INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
   END;
   CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
     INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
   END;
   CREATE TRIGGER messages_au AFTER UPDATE OF content ON messages BEGIN
     INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
     INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
   END;`,
  // 3 — Phase 5 and 9: provider quota flags and the activity log.
  `CREATE TABLE provider_state (
     provider TEXT PRIMARY KEY,
     flag TEXT NOT NULL,
     detail TEXT,
     reset_at INTEGER,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE exec_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at INTEGER NOT NULL,
     kind TEXT NOT NULL,
     detail TEXT NOT NULL
   );`,
  // 4 — Phase 7: long-term memory.
  `CREATE TABLE memories (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     text TEXT NOT NULL,
     category TEXT NOT NULL,
     pinned INTEGER NOT NULL DEFAULT 0,
     source_conversation_id TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE VIRTUAL TABLE memories_fts USING fts5(text, content='memories', content_rowid='id');
   CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
     INSERT INTO memories_fts(rowid, text) VALUES (new.id, new.text);
   END;
   CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
     INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.id, old.text);
   END;
   CREATE TRIGGER memories_au AFTER UPDATE OF text ON memories BEGIN
     INSERT INTO memories_fts(memories_fts, rowid, text) VALUES ('delete', old.id, old.text);
     INSERT INTO memories_fts(rowid, text) VALUES (new.id, new.text);
   END;`,
  // 5 — Phase 7: the Obsidian index. Derived data only; never written into the vault.
  `CREATE TABLE obsidian_notes (
     path TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     mtime INTEGER NOT NULL
   );
   CREATE TABLE obsidian_chunks (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     path TEXT NOT NULL REFERENCES obsidian_notes(path) ON DELETE CASCADE,
     heading TEXT,
     content TEXT NOT NULL
   );
   CREATE INDEX obsidian_chunks_by_path ON obsidian_chunks(path);
   CREATE VIRTUAL TABLE obsidian_fts USING fts5(title, heading, content, tokenize='unicode61 remove_diacritics 2');
   `,
  // 6 — Phase 9: files attached to a message (absolute paths inside granted folders).
  `ALTER TABLE messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';`,
  // 7 — reasoning shown separately, projects, and documents read on this PC (text only).
  `ALTER TABLE messages ADD COLUMN reasoning TEXT NOT NULL DEFAULT '';
   CREATE TABLE projects (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     instructions TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   ALTER TABLE conversations ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
   CREATE TABLE documents (
     id TEXT PRIMARY KEY,
     conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
     project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     unit_count INTEGER NOT NULL,
     sections TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX documents_by_conversation ON documents(conversation_id);
   CREATE INDEX documents_by_project ON documents(project_id);`,
  // 8 — pictures attached to a message (resized on this PC before they are stored).
  `CREATE TABLE images (
     id TEXT PRIMARY KEY,
     message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     mime TEXT NOT NULL,
     data BLOB NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX images_by_message ON images(message_id);`,
  // 9 — saved prompts for the "/" menu, with twelve starters you can edit or delete.
  // They are added here, once, so a starter you delete stays deleted.
  `CREATE TABLE prompts (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     text TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   INSERT INTO prompts (id, title, text, created_at, updated_at) VALUES
     ('starter-01', 'Explain simply', 'Explain {topic} in simple words, as if to a 15-year-old. Use one everyday example.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-02', 'Summarise', 'Summarise this in five short bullet points:' || char(10) || char(10) || '{text}', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-03', 'Make notes', 'Make clear study notes on {topic}: headings, the key points, and any formulas, dates or names to remember.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-04', 'Fix grammar', 'Fix the grammar and spelling in this text. Keep my meaning and tone, then list what you changed:' || char(10) || char(10) || '{text}', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-05', 'Formal email', 'Write a short, polite, formal email to {who} about {subject}. The main point: {point}.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-06', 'Leave application (Hindi)', 'Write a leave application in Hindi to {whom}, asking for {number of days} days of leave from {date} because {reason}. Keep it polite and formal.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-07', 'Translate to Hindi', 'Translate this into natural, everyday Hindi:' || char(10) || char(10) || '{text}', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-08', 'Translate to English', 'Translate this into natural, everyday English:' || char(10) || char(10) || '{text}', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-09', 'Step-by-step maths', 'Solve this step by step. Explain each step in simple words and give the final answer at the end:' || char(10) || char(10) || '{problem}', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-10', 'Compare two things', 'Compare {first thing} and {second thing} in a table: what each one is, the main differences, strengths, weaknesses, and when to choose which.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-11', 'Interview practice', 'Interview me for a {job} job. Ask one question at a time and wait for my answer, then give short feedback before the next question.', unixepoch() * 1000, unixepoch() * 1000),
     ('starter-12', 'Make a timetable', 'Make a daily timetable to {goal}. I have {hours} hours a day, from {start date} to {end date}. Include short breaks.', unixepoch() * 1000, unixepoch() * 1000);`,
  // 10 — starred replies (when they were starred; empty when not).
  `ALTER TABLE messages ADD COLUMN starred_at INTEGER;
   CREATE INDEX messages_starred ON messages(starred_at) WHERE starred_at IS NOT NULL;`,
  // 11 — chats pinned to the top of the list (when they were pinned; empty when not).
  `ALTER TABLE conversations ADD COLUMN pinned_at INTEGER;`,
  // 12 — tags on chats ("Physics", "Job"). Deleting a tag never deletes its chats.
  `CREATE TABLE tags (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE conversation_tags (
     conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
     tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
     PRIMARY KEY (conversation_id, tag_id)
   );
   CREATE INDEX conversation_tags_by_tag ON conversation_tags(tag_id);`,
  // 13 — archived chats: hidden from Recents and the main list, never deleted.
  `ALTER TABLE conversations ADD COLUMN archived_at INTEGER;`,
  // 14 — versions of messages. Each message points at the one before it, and on_path marks the
  // version shown. Existing chats become one straight line in their current order, all shown.
  `ALTER TABLE messages ADD COLUMN parent_id TEXT;
   ALTER TABLE messages ADD COLUMN on_path INTEGER NOT NULL DEFAULT 1;
   UPDATE messages SET parent_id = (
     SELECT p.id FROM messages p
     WHERE p.conversation_id = messages.conversation_id
       AND (p.created_at < messages.created_at OR (p.created_at = messages.created_at AND p.rowid < messages.rowid))
     ORDER BY p.created_at DESC, p.rowid DESC
     LIMIT 1
   );
   CREATE INDEX messages_by_parent ON messages(conversation_id, parent_id);`,
]

/** Runs the migrations not yet applied, up to `upTo` (all of them unless a test asks for fewer). */
function migrate(database: DatabaseSync, upTo = MIGRATIONS.length): void {
  database.exec(MIGRATIONS[0])
  const row = database.prepare(`SELECT value FROM app_meta WHERE key = 'schema_version'`).get() as
    | { value: string }
    | undefined
  let version = row ? Number(row.value) : 1
  if (!row) database.prepare(`INSERT INTO app_meta (key, value) VALUES ('schema_version', '1')`).run()
  while (version < upTo) {
    database.exec('BEGIN')
    try {
      database.exec(MIGRATIONS[version])
      version += 1
      database.prepare(`UPDATE app_meta SET value = ? WHERE key = 'schema_version'`).run(String(version))
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }
}

export function openDatabase(): void {
  try {
    db = new DatabaseSync(join(app.getPath('userData'), 'amber.db'))
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
    migrate(db)
    openError = null
  } catch (error) {
    openError = error instanceof Error ? error.message : String(error)
    db?.close()
    db = null
  }
}

/**
 * Unit tests only: run the real migrations on a database in memory and use it instead. `upTo`
 * stops at an older schema, so a test can add old data and then check the next migration.
 */
export function useDatabaseForTests(database: DatabaseSync, upTo?: number): void {
  database.exec('PRAGMA foreign_keys = ON;')
  migrate(database, upTo)
  db = database
}

export function closeDatabase(): void {
  if (!db) return
  try {
    db.close()
  } finally {
    db = null
  }
}

/** The open database. Throws a readable error when start-up could not open it. */
export function getDb(): DatabaseSync {
  if (!db) throw new Error(openError ? `The database could not be opened: ${openError}` : 'The database is closed')
  return db
}

export function databaseDiagnostics(): Diagnostics['database'] {
  if (!db) return { ok: false, sqliteVersion: null, fts5: false, error: openError ?? 'not open' }
  try {
    const { v } = db.prepare('SELECT sqlite_version() AS v').get() as { v: string }
    let fts5 = false
    try {
      db.exec('CREATE VIRTUAL TABLE temp.fts_probe USING fts5(x); DROP TABLE temp.fts_probe;')
      fts5 = true
    } catch {
      fts5 = false
    }
    return { ok: true, sqliteVersion: v, fts5 }
  } catch (error) {
    return { ok: false, sqliteVersion: null, fts5: false, error: String(error) }
  }
}

/** Every automation, agent action and blocked request is written here (Privacy → Activity). */
export function logActivity(kind: string, detail: string): void {
  try {
    getDb().prepare('INSERT INTO exec_log (at, kind, detail) VALUES (?, ?, ?)').run(Date.now(), kind, detail.slice(0, 2000))
  } catch {
    // Logging must never break the action it records.
  }
}

export function recentActivity(limit: number): { id: number; at: number; kind: string; detail: string }[] {
  const n = Math.max(1, Math.min(500, Math.floor(limit) || 100))
  return getDb().prepare('SELECT id, at, kind, detail FROM exec_log ORDER BY id DESC LIMIT ?').all(n) as {
    id: number
    at: number
    kind: string
    detail: string
  }[]
}
