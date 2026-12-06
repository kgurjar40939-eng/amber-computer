import type { SavedPrompt } from '@shared/types'

// The "/" menu in the message box: which prompts match what you typed, and where the first
// blank is once a prompt is inserted. Kept free of React so it can be unit-tested.

/** What was typed after "/", when the message box starts with it and is still one line. Otherwise null. */
export function slashQuery(text: string): string | null {
  if (!text.startsWith('/') || text.includes('\n')) return null
  return text.slice(1)
}

/**
 * Saved prompts whose name or text contains every typed word. Names that start with what you
 * typed come first, then other name matches, then matches inside the prompt text.
 */
export function matchPrompts(prompts: SavedPrompt[], query: string): SavedPrompt[] {
  const q = query.trim().toLowerCase()
  if (!q) return prompts
  const words = q.split(/\s+/)
  const starts: SavedPrompt[] = []
  const inName: SavedPrompt[] = []
  const inText: SavedPrompt[] = []
  for (const p of prompts) {
    const name = p.title.toLowerCase()
    if (name.startsWith(q)) starts.push(p)
    else if (words.every((w) => name.includes(w))) inName.push(p)
    else if (words.every((w) => `${name} ${p.text.toLowerCase()}`.includes(w))) inText.push(p)
  }
  return [...starts, ...inName, ...inText]
}

/** A blank is a short piece of text in curly brackets, such as {topic}. */
const BLANK = /\{[^{}\n]{1,60}\}/

/** Where the first blank starts and ends, so it can be selected and typed over. The end of the text if there is none. */
export function firstBlank(text: string): [number, number] {
  const match = BLANK.exec(text)
  return match ? [match.index, match.index + match[0].length] : [text.length, text.length]
}
