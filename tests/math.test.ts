import { describe, expect, it } from 'vitest'
import { latexToText, prepareMath } from '../src/shared/math'

describe('latexToText', () => {
  it('writes the quadratic formula readably', () => {
    expect(latexToText('x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}')).toBe('x = (-b ± √(b²-4ac))/(2a)')
  })

  it('handles powers, indices, Greek letters and units', () => {
    expect(latexToText('\\pi r^2')).toBe('π r²')
    expect(latexToText('a_{n+1} = a_n + d')).toBe('aₙ₊₁ = aₙ + d')
    expect(latexToText('e^{i\\theta}')).toBe('e^(iθ)')
    expect(latexToText('90^\\circ')).toBe('90°')
    expect(latexToText('\\text{speed} = \\frac{d}{t}')).toBe('speed = d/t')
    expect(latexToText('\\left( \\frac{1}{2} \\right)^3')).toBe('( 1/2 )³')
  })
})

describe('prepareMath', () => {
  it('leaves text without maths alone', () => {
    expect(prepareMath('Hello there')).toBe('Hello there')
  })

  it('keeps inline $…$ maths', () => {
    expect(prepareMath('Area is $\\pi r^2$ here')).toBe('Area is $\\pi r^2$ here')
    expect(prepareMath('Let $x$ be 2')).toBe('Let $x$ be 2')
  })

  it('escapes dollars that are money', () => {
    expect(prepareMath('It costs $5 and $10.')).toBe('It costs \\$5 and \\$10.')
    expect(prepareMath('Only $20 today')).toBe('Only \\$20 today')
  })

  it('turns \\( \\) into inline maths', () => {
    expect(prepareMath('So \\( a^2 + b^2 = c^2 \\) holds')).toBe('So $a^2 + b^2 = c^2$ holds')
  })

  it('turns \\[ \\] on its own line into a display block', () => {
    expect(prepareMath('Formula:\n\\[ E = mc^2 \\]\nDone')).toBe('Formula:\n$$\nE = mc^2\n$$\nDone')
  })

  it('leaves escaped brackets that are not maths', () => {
    expect(prepareMath('Use array\\[0\\] and see \\[1\\]')).toBe('Use array\\[0\\] and see \\[1\\]')
  })

  it('turns a line holding only $$…$$ into a display block', () => {
    expect(prepareMath('$$\\frac{a}{b}$$')).toBe('$$\n\\frac{a}{b}\n$$')
  })

  it('keeps multi-line $$ blocks', () => {
    const block = 'See:\n$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$'
    expect(prepareMath(block)).toBe(block)
  })

  it('shows an unclosed $$ as text while the reply is still arriving', () => {
    expect(prepareMath('Here:\n$$\nx = 1')).toBe('Here:\n\\$\\$\nx = 1')
  })

  it('never touches code', () => {
    const code = 'Run `echo $HOME` or:\n```sh\nprice=$5\necho \\(x\\)\n```'
    expect(prepareMath(code)).toBe(code)
  })

  it('keeps escaped dollars as they are', () => {
    expect(prepareMath('A \\$5 note')).toBe('A \\$5 note')
  })
})
