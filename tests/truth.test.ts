import { describe, expect, it } from 'vitest'
import { containsQuote, nearlyContainsQuote } from '../src/agent/text'

// The quote checks behind the truth checks.

const PDF = 'Rated voltage: 415 V, 3-phase, 4-wire, 50 Hz.\nRated short-time withstand current: 50 kA for 1 second.\nBusbars: aluminium, tin-plated joints.'
const EMAIL = 'The GEN-01 submittal will be sent on 8 December 2026. We also have to tell you that the factory test bay is booked, so delivery of the generator set on PO-4503 moves from 10 February 2027 to 24 February 2027.'

describe('quote checks', () => {
  it('accepts an exact quote whatever the punctuation and line breaks', () => {
    expect(containsQuote(PDF, 'rated short-time withstand current: 50 kA for 1 second')).toBe(true)
  })

  it('accepts several excerpts only when every one is in the text', () => {
    expect(containsQuote(PDF, 'Rated voltage: 415 V\nBusbars: aluminium')).toBe(true)
    expect(containsQuote(PDF, 'Rated voltage: 415 V\nBusbars: tinned copper')).toBe(false)
  })

  it('accepts a near-verbatim quote with a word or two missing', () => {
    expect(containsQuote(EMAIL, 'so delivery on PO-4503 moves from 10 February 2027 to 24 February 2027')).toBe(false)
    expect(nearlyContainsQuote(EMAIL, 'so delivery on PO-4503 moves from 10 February 2027 to 24 February 2027')).toBe(true)
  })

  it('never accepts a changed number or a made-up sentence', () => {
    expect(nearlyContainsQuote(PDF, 'Rated short-time withstand current: 65 kA for 1 second')).toBe(false)
    expect(nearlyContainsQuote(EMAIL, 'Halden promised the generator by the end of January 2027 at the latest')).toBe(false)
  })
})
