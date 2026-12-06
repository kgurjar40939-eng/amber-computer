import { describe, expect, it } from 'vitest'
import { REWRITE_STYLES, rewriteTurns } from '../src/main/chat/rewrite'

describe('rewriting a reply', () => {
  it('shows the model its question and answer, then asks for the rewrite', () => {
    const turns = rewriteTurns('You are Amber.', 'What is a force?', 'A push or a pull [S1].', 'shorter')
    expect(turns.map((t) => t.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(turns[2].content).toBe('A push or a pull [S1].')
    expect(turns[3].content).toContain('much shorter')
    expect(turns[3].content).toContain('citation marks such as [S1]')
  })

  it('has a request for each option, Hindi in Devanagari', () => {
    expect(REWRITE_STYLES).toEqual(['shorter', 'simpler', 'detail', 'hindi', 'english'])
    const asks = REWRITE_STYLES.map((style) => rewriteTurns('', 'q', 'a', style)[3].content)
    expect(new Set(asks).size).toBe(5)
    expect(asks[3]).toContain('Hindi, in Devanagari script')
    expect(asks[4]).toContain('in English')
  })
})
