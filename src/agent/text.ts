import type { ModelFn, ToolMessage } from './types'

// Small text helpers shared by the truth checks and the AI specialists.

/** Lower case, letters and digits only, single spaces: "50 kA, for 1 s." -> "50 ka for 1 s". */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * True when `quote` appears in `text`, ignoring case, punctuation and line breaks. A quote made of
 * several excerpts (joined by line breaks, "…", " | ", " / ", "; " or ", " before a new item) passes only
 * when every excerpt appears word for word.
 */
export function containsQuote(text: string, quote: string): boolean {
  const haystack = ` ${normalizeForMatch(text)} `
  const found = (part: string): boolean => {
    const q = normalizeForMatch(part)
    return q.length >= 4 && haystack.includes(` ${q} `)
  }
  if (found(quote)) return true
  const parts = quote
    .split(/\r?\n|\\n|\s*(?:\.\.\.|…)\s*|\s+\|\s+|\s+\/\s+|;\s+|,\s+(?=[A-Z0-9])/)
    .map((p) => p.trim())
    .filter((p) => normalizeForMatch(p).length > 0)
  return parts.length > 1 && parts.every(found)
}

/**
 * A near-verbatim quote: at least 85% of its words appear in the text in the same order, within a
 * stretch not much longer than the quote (a model that drops a word or two). Needs 6+ words, so a
 * short made-up phrase never passes. Callers lower the confidence when only this check passes.
 */
export function nearlyContainsQuote(text: string, quote: string): boolean {
  const q = normalizeForMatch(quote).split(' ').filter(Boolean)
  if (q.length < 6) return false
  const t = normalizeForMatch(text).split(' ')
  const span = Math.ceil(q.length * 1.4)
  // Numbers must match exactly: "65 kA" is not a near-verbatim "50 kA".
  const numbers = q.filter((w) => /\d/.test(w))
  for (let start = 0; start < t.length; start++) {
    if (!q.slice(0, 3).includes(t[start]!)) continue
    // Longest common subsequence of the quote and this stretch of text.
    const window = t.slice(start, start + span)
    if (!numbers.every((n) => window.includes(n))) continue
    let prev = new Array<number>(window.length + 1).fill(0)
    for (const word of q) {
      const row = new Array<number>(window.length + 1).fill(0)
      for (let j = 1; j <= window.length; j++) row[j] = word === window[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, row[j - 1]!)
      prev = row
    }
    if (prev[window.length]! / q.length >= 0.85) return true
  }
  return false
}

/** Parses a model's JSON reply, allowing a ```json fence around it. */
export function parseJsonReply(text: string | null): unknown {
  if (!text) throw new Error('The model sent no text')
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  const body = (fenced ? fenced[1] : text)!.trim()
  const start = body.search(/[[{]/)
  return JSON.parse(start > 0 ? body.slice(start) : body)
}

export interface JsonAnswer {
  value: unknown
  usage: { calls: number; inputTokens: number; outputTokens: number; seconds: number; model: string }
}

/** Asks the model for JSON (no tools). If the reply is not valid JSON, asks once more. */
export async function askJson(model: ModelFn, messages: ToolMessage[]): Promise<JsonAnswer> {
  const usage = { calls: 0, inputTokens: 0, outputTokens: 0, seconds: 0, model: '' }
  let turns = messages
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await model(turns, [])
    usage.calls += 1
    usage.inputTokens += result.usage.inputTokens
    usage.outputTokens += result.usage.outputTokens
    usage.seconds += result.seconds
    usage.model = result.model
    try {
      return { value: parseJsonReply(result.message.content), usage }
    } catch {
      turns = [...turns, { role: 'assistant', content: result.message.content ?? '' }, { role: 'user', content: 'That was not valid JSON. Reply again with the JSON only.' }]
    }
  }
  throw new Error('The model did not return valid JSON twice')
}
