import { Check, Copy } from 'lucide-react'
import { memo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'
import { prepareMath } from '@shared/math'

function CodeBlock({ children, language }: { children: ReactNode; language: string | null }) {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(ref.current?.innerText ?? '')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="codewrap">
      {language && <span className="code-lang">{language}</span>}
      <button type="button" className="btn ghost icon copy" onClick={() => void copy()} aria-label="Copy code" title="Copy code">
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}

/** "[S1]" (a document passage) and "[W2]" (a web page) become small numbered marks, except in code. */
const CITATION = /[ \t]?\[([SW])(\d{1,2})\]/g
function markCitations(text: string): string {
  return text
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, i) => (i % 2 ? part : part.replace(CITATION, (_m, kind: string, n: string) => `[${n}](#cite-${kind}${n})`)))
    .join('')
}

/** KaTeX never runs commands that load links or files (trust is off), and limits sizes. */
const KATEX = { throwOnError: false, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 500, errorColor: 'var(--text-muted)' } as const

/**
 * AI output as Markdown with tables, maths formulas and highlighted code. Raw HTML in the text
 * is never rendered (react-markdown's default), which matters because model output is untrusted.
 */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, KATEX], [rehypeHighlight, { detect: false }]]}
      components={{
        pre({ children }) {
          const child = Array.isArray(children) ? children[0] : children
          const className: string =
            (child as { props?: { className?: string } } | null)?.props?.className ?? ''
          const language = /language-([\w-]+)/.exec(className)?.[1] ?? null
          return <CodeBlock language={language}>{children}</CodeBlock>
        },
        a({ href, children }) {
          const cite = href ? /^#cite-([SW])(\d+)$/.exec(href) : null
          if (cite) {
            return (
              <sup className="cite" title={cite[1] === 'W' ? `Web page ${cite[2]}` : `Source ${cite[2]}`}>
                {cite[2]}
              </sup>
            )
          }
          return (
            <a
              href={href}
              onClick={(event) => {
                event.preventDefault()
                if (href) void window.amber.app.openExternal(href).catch(() => undefined)
              }}
            >
              {children}
            </a>
          )
        },
        img({ alt }) {
          // Remote images could track you; they are shown as text only.
          return <span className="muted">[image: {alt ?? 'untitled'}]</span>
        },
      }}
    >
      {markCitations(prepareMath(text))}
    </ReactMarkdown>
  )
})
