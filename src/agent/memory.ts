import { retrievePassages, type Chunk } from '../main/chat/retrieval'
import { daysBetween } from './context'
import type { AgentDb } from './db'
import type { Project } from './project'
import type { MemoryFact } from './types'

// Project memory: facts a job learned that matter for later jobs ("Halden slipped GEN-01 by 14 days"),
// each with its source. Facts from memory are always shown as "from memory", never as new findings.

const MAX_FACTS_IN_PROMPT = 12

/** Facts matching a query, best first (BM25 passage search). */
export function searchMemory(db: AgentDb, query: string, limit = 8): MemoryFact[] {
  const facts = db.listMemory()
  const chunks: Chunk[] = facts.map((f) => ({ documentId: String(f.id), documentName: 'memory', page: f.id, location: `fact #${f.id}`, text: `${f.fact} ${f.source}` }))
  const hits = retrievePassages(query, chunks, { maxChunks: limit, maxChars: 4000 })
  return hits.map((h) => facts.find((f) => String(f.id) === h.documentId)!).filter(Boolean)
}

/** The facts to give a new job: all of them while memory is small, otherwise the best matches. */
export function relevantMemory(db: AgentDb, goal: string): MemoryFact[] {
  const facts = db.listMemory()
  if (facts.length <= MAX_FACTS_IN_PROMPT) return facts
  return searchMemory(db, goal, MAX_FACTS_IN_PROMPT)
}

/**
 * What a finished job learned about how fast vendors answer: for each email it sent, the first
 * reply from that address and how many days it took (or that none came). Saved with the reply and
 * the send action as sources, so later jobs can plan around slow vendors.
 */
export function learnReplyTimes(db: AgentDb, project: Project, jobId: string, today: string): MemoryFact[] {
  const vendors = new Map(project.readCsv('vendors.csv').rows.map((r) => [(r.values.email ?? '').toLowerCase(), r.values.vendor ?? '']))
  const inbox = project.messages('inbox')
  const sent = db.actionsFor(jobId).filter((a) => a.kind === 'tool' && a.name === 'send_email' && a.status === 'done' && !(a.output as { skipped?: string })?.skipped)
  const learned: MemoryFact[] = []
  for (const a of sent) {
    const to = String((a.input as { to?: string }).to ?? '').toLowerCase()
    const vendor = vendors.get(to) || to
    const reply = inbox.find((m) => m.from.toLowerCase() === to && m.date > a.day)
    const fact = reply
      ? `${vendor} replied ${daysBetween(a.day, reply.date)} day(s) after a chase (sent ${a.day}, reply ${reply.date}: "${reply.subject}").`
      : `${vendor} had not replied by ${today}, ${daysBetween(a.day, today)} day(s) after a chase sent ${a.day}.`
    const source = reply ? `${reply.file}, message ${reply.id}; job ${jobId}, action #${a.id} (send_email)` : `job ${jobId}, action #${a.id} (send_email)`
    learned.push(addFact(db, fact, source, jobId))
  }
  return learned
}

/** Adds a fact. A fact without a source is refused: memory must never hold unsourced claims. */
export function addFact(db: AgentDb, fact: string, source: string, jobId: string | null): MemoryFact {
  const clean = fact.trim()
  if (!clean) throw new Error('A memory fact needs some text')
  if (!source.trim()) throw new Error('A memory fact needs a source (a file and location, or a job and action id); it was not saved')
  const duplicate = db.listMemory().find((f) => f.fact.toLowerCase() === clean.toLowerCase())
  if (duplicate) return duplicate
  return db.addMemory(clean.slice(0, 600), source.trim().slice(0, 300), jobId)
}
