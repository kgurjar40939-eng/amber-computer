// Gets model output ready for the maths renderer (remark-math + KaTeX).
//
// Models write formulas in different ways. This turns them into the one form the renderer reads:
// - \( … \) becomes $ … $ (inline) and \[ … \] becomes $$ … $$ (on its own line: a centred block)
// - a line holding only $$ … $$ becomes a centred block
// - a lone $ that is money ("costs $5 and $10") is escaped, so it stays plain text
// Code (``` blocks and `inline code`) is never changed.

/** Inline maths by Pandoc's rule: no space just inside the dollars, closing $ not followed by a digit. */
const INLINE = /^\$(?=[^\s$])(?:\\.|[^$\\\n])*?[^\s$\\]\$(?!\d)/

/** Bracketed text that is clearly maths, not an escaped bracket like array\[0\] or \[1\]. */
const LOOKS_LIKE_MATH = /\\[a-zA-Z]+|[\^_=<>+]|\d\s*[-*/]\s*\d/

function escapeMoney(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      out += ch + text[i + 1]
      i += 2
      continue
    }
    if (ch !== '$') {
      out += ch
      i += 1
      continue
    }
    if (text[i + 1] === '$') {
      const end = text.indexOf('$$', i + 2)
      if (end > i + 2) {
        out += text.slice(i, end + 2)
        i = end + 2
        continue
      }
      // Not closed (yet, while a reply streams in): show the dollars as text.
      out += '\\$\\$'
      i += 2
      continue
    }
    const inline = INLINE.exec(text.slice(i))
    if (inline) {
      out += inline[0]
      i += inline[0].length
      continue
    }
    out += '\\$'
    i += 1
  }
  return out
}

function mathInText(text: string): string {
  return escapeMoney(
    text
      // \[ … \] on its own line(s): a display block.
      .replace(/(^|\n)([ \t]*)\\\[([\s\S]+?)\\\][ \t]*(?=\n|$)/g, (_m, nl: string, indent: string, body: string) => `${nl}${indent}$$\n${indent}${body.trim()}\n${indent}$$`)
      // \[ … \] inside a sentence, only when it is clearly maths.
      .replace(/\\\[([^\n]+?)\\\]/g, (m, body: string) => (LOOKS_LIKE_MATH.test(body) ? `$$${body.trim()}$$` : m))
      .replace(/\\\(([\s\S]+?)\\\)/g, (_m, body: string) => `$${body.trim()}$`)
      // A line that is only $$ … $$: a display block.
      .replace(/(^|\n)([ \t]*)\$\$([^\n$]+?)\$\$[ \t]*(?=\n|$)/g, (_m, nl: string, indent: string, body: string) => `${nl}${indent}$$\n${indent}${body.trim()}\n${indent}$$`),
  )
}

export function prepareMath(text: string): string {
  if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) return text
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : mathInText(part)))
    .join('')
}

// ---------------------------------------------------------------- formulas as plain text

const SYMBOLS: Record<string, string> = {
  pm: '±', mp: '∓', times: '×', cdot: '·', div: '÷', ast: '∗', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', propto: '∝', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒',
  Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔', implies: '⇒', iff: '⇔', sum: 'Σ', prod: 'Π', int: '∫', oint: '∮',
  partial: '∂', nabla: '∇', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀',
  exists: '∃', neg: '¬', land: '∧', lor: '∨', angle: '∠', triangle: '△', perp: '⊥', parallel: '∥', circ: '∘', degree: '°',
  ldots: '…', cdots: '⋯', dots: '…', prime: '′', hbar: 'ħ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp', lim: 'lim',
  min: 'min', max: 'max', quad: ' ', qquad: ' ',
}
const SUPERSCRIPT: Record<string, string> = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', '°': '°',
}
const SUBSCRIPT: Record<string, string> = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', o: 'ₒ', x: 'ₓ', i: 'ᵢ', n: 'ₙ', k: 'ₖ', m: 'ₘ', t: 'ₜ',
}
const WRAPPERS = new Set(['text', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathbb', 'mathcal', 'operatorname', 'textbf', 'textit', 'boldsymbol', 'vec', 'bar', 'hat', 'overline'])

/** A one-character or plain-number argument needs no brackets; anything longer gets them. */
const bracket = (s: string): string => (/^(\p{L}|\d+(\.\d+)?)$/u.test(s) || /^\(.*\)$/.test(s) ? s : `(${s})`)
const raised = (s: string, map: Record<string, string>, mark: string): string =>
  [...s].every((c) => c in map) ? [...s].map((c) => map[c]).join('') : `${mark}${bracket(s)}`

/**
 * A LaTeX formula as readable text, for places that can't draw formulas (Word files):
 * "\frac{-b \pm \sqrt{b^2-4ac}}{2a}" becomes "(-b ± √(b²-4ac))/(2a)".
 */
export function latexToText(latex: string): string {
  const src = latex
  let i = 0
  const skipSpaces = (): void => {
    while (src[i] === ' ') i += 1
  }
  const argument = (): string => {
    skipSpaces()
    if (src[i] === '{') {
      i += 1
      const inner = until('}')
      i += 1
      return inner.trim()
    }
    if (src[i] === '\\') return command()
    return src[i++] ?? ''
  }
  const command = (): string => {
    i += 1
    const name = /^[a-zA-Z]+/.exec(src.slice(i))?.[0]
    if (!name) {
      const ch = src[i++] ?? ''
      return ch === '!' ? '' : ',; '.includes(ch) ? ' ' : ch
    }
    i += name.length
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const top = argument()
      const bottom = argument()
      return `${bracket(top)}/${bracket(bottom)}`
    }
    if (name === 'sqrt') {
      skipSpaces()
      let degree = ''
      if (src[i] === '[') {
        const end = src.indexOf(']', i)
        degree = end > i ? src.slice(i + 1, end) : ''
        i = end > i ? end + 1 : i + 1
      }
      return `${degree ? raised(degree, SUPERSCRIPT, '') : ''}√${bracket(argument())}`
    }
    if (name === 'left' || name === 'right') {
      skipSpaces()
      const delimiter = src[i] === '\\' ? command() : (src[i++] ?? '')
      return delimiter === '.' ? '' : delimiter
    }
    if (WRAPPERS.has(name)) return argument()
    return SYMBOLS[name] ?? name
  }
  const until = (end?: string): string => {
    let out = ''
    while (i < src.length && src[i] !== end) {
      const ch = src[i]
      if (ch === '\\') out += command()
      else if (ch === '{') {
        i += 1
        out += until('}')
        i += 1
      } else if (ch === '^') {
        i += 1
        const power = argument()
        out += power === '∘' || power === '°' ? '°' : raised(power, SUPERSCRIPT, '^')
      } else if (ch === '_') {
        i += 1
        out += raised(argument(), SUBSCRIPT, '_')
      } else {
        out += ch === '~' ? ' ' : ch
        i += 1
      }
    }
    return out
  }
  return until().replace(/\s+/g, ' ').trim()
}
