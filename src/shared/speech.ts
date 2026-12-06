/** Maths written in LaTeX, said in words: "\frac{a}{b}" is "a over b", "x^2" is "x squared". */
function speakMaths(text: string): string {
  return text
    .replace(/\\\(|\\\)|\\\[|\\\]|\$/g, ' ')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 over $2 ')
    .replace(/\\sqrt\{([^{}]*)\}/g, ' square root of $1 ')
    .replace(/\^\{?2\}?/g, ' squared ')
    .replace(/\^\{?3\}?/g, ' cubed ')
    .replace(/\^\{([^{}]*)\}|\^(\w)/g, ' to the power $1$2 ')
    .replace(/\\(times|cdot)\b/g, ' times ')
    .replace(/\\(div)\b/g, ' divided by ')
    .replace(/\\(pm)\b/g, ' plus or minus ')
    .replace(/\\(leq?)\b/g, ' less than or equal to ')
    .replace(/\\(geq?)\b/g, ' greater than or equal to ')
    .replace(/\\(neq?)\b/g, ' not equal to ')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/[{}]/g, ' ')
}

/** Markdown and code are read badly by speech engines; speak plain sentences instead. */
export function speakable(markdown: string): string {
  return speakMaths(markdown.replace(/```[\s\S]*?```/g, ' (code omitted) ').replace(/\s?\[[SW]\d{1,2}\]/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
