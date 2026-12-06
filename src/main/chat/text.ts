// Small text helpers with no Electron dependency, so they can be unit tested directly.

const STOP_WORDS = new Set(
  'a an and are as at be but by can do does for from has have how i in is it its me my of on or our so that the their them then there these they this to was we what when where which who why will with you your'.split(
    ' ',
  ),
)

/**
 * Turns free text into a safe SQLite FTS5 query: words are quoted (so punctuation and FTS
 * operators in the text cannot break the query) and joined with OR. Returns '' when nothing is left.
 */
export function ftsQuery(text: string, maxTerms = 12): string {
  const words = text
    .toLowerCase()
    .normalize('NFKC')
    // \p{M} keeps combining marks: Hindi vowel signs and the virama are marks, not letters.
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
  const unique = [...new Set(words)].slice(0, maxTerms)
  return unique.map((w) => `"${w.replace(/"/g, '')}"`).join(' OR ')
}

/** A conversation title from the first message: first line, trimmed to a readable length. */
export function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/)[0].replace(/\s+/g, ' ')
  if (!line) return 'New conversation'
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

/** Rough token estimate (about 4 characters per token for English text). */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4)

/**
 * Some models write their reasoning inline as <think>…</think> before the answer, instead of
 * Ollama's separate `thinking` field. This splits a streamed reply into reasoning and answer as
 * the text arrives, including tags that are cut across two chunks.
 */
export class ThinkSplitter {
  private buffer = ''
  private state: 'start' | 'think' | 'answer' = 'start'

  push(chunk: string): { reasoning: string; content: string } {
    this.buffer += chunk
    let reasoning = ''
    let content = ''
    for (;;) {
      if (this.state === 'start') {
        const lead = this.buffer.trimStart()
        if (lead.startsWith('<think>')) {
          this.buffer = lead.slice('<think>'.length)
          this.state = 'think'
          continue
        }
        if ('<think>'.startsWith(lead)) return { reasoning, content } // still might be the tag
        this.state = 'answer'
        continue
      }
      if (this.state === 'think') {
        const end = this.buffer.indexOf('</think>')
        if (end >= 0) {
          reasoning += this.buffer.slice(0, end)
          this.buffer = this.buffer.slice(end + '</think>'.length).replace(/^\s+/, '')
          this.state = 'answer'
          continue
        }
        // Keep a tail that could be the start of "</think>".
        const keep = Math.min(this.buffer.length, '</think>'.length - 1)
        reasoning += this.buffer.slice(0, this.buffer.length - keep)
        this.buffer = this.buffer.slice(this.buffer.length - keep)
        return { reasoning, content }
      }
      content += this.buffer
      this.buffer = ''
      return { reasoning, content }
    }
  }

  /** Whatever is left when the reply ends. */
  end(): { reasoning: string; content: string } {
    const rest = this.buffer
    this.buffer = ''
    if (this.state === 'think') return { reasoning: rest, content: '' }
    return { reasoning: '', content: rest }
  }
}
