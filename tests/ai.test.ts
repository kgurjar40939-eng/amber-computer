import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings } from '../src/shared/settings'
import { costAllowed, costClass } from '../src/main/ai/costPolicy'
import { lines, ndjson, sse } from '../src/main/ai/stream'

/** A byte stream delivered in awkward chunks, the way networks really behave. */
function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c))
      controller.close()
    },
  })
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of gen) out.push(item)
  return out
}

describe('stream parsers', () => {
  it('joins lines split across chunks and handles CRLF', async () => {
    expect(await collect(lines(streamOf('he', 'llo\r\nwor', 'ld\nlast')))).toEqual(['hello', 'world', 'last'])
  })

  it('keeps a multi-byte character split between chunks intact', async () => {
    const bytes = new TextEncoder().encode('नमस्ते\n')
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 4))
        c.enqueue(bytes.slice(4))
        c.close()
      },
    })
    expect(await collect(lines(stream))).toEqual(['नमस्ते'])
  })

  it('parses Ollama NDJSON and skips blank lines', async () => {
    const out = await collect(ndjson(streamOf('{"message":{"content":"Hi"}}\n\n{"done":', 'true}\n')))
    expect(out).toEqual([{ message: { content: 'Hi' } }, { done: true }])
  })

  it('parses SSE events, comments and multi-line data', async () => {
    const out = await collect(sse(streamOf(': keep-alive\n', 'event: delta\ndata: {"a":1}\n\n', 'data: line1\ndata: line2\n\n', 'data: [DONE]\n\n')))
    expect(out).toEqual([
      { event: 'delta', data: '{"a":1}' },
      { event: null, data: 'line1\nline2' },
      { event: null, data: '[DONE]' },
    ])
  })
})

describe('ZERO-COST policy', () => {
  const s = DEFAULT_SETTINGS

  it('treats Ollama as local and free', () => {
    expect(costClass('ollama', 'qwen2.5:3b', s)).toBe('local-free')
  })

  it('only lets OpenRouter models priced 0 through', () => {
    expect(costClass('openrouter', 'meta-llama/llama-3.3-70b-instruct:free', s)).toBe('free-confirmed')
    expect(costClass('openrouter', 'openai/gpt-4o', s)).toBe('paid')
    expect(costClass('openrouter', 'some/model', s, new Set(['some/model']))).toBe('free-confirmed')
  })

  it('needs your confirmation before Gemini or Groq count as free', () => {
    expect(costClass('gemini', 'gemini-2.5-flash', s)).toBe('unknown')
    const confirmed = mergeSettings(s, { providers: { gemini: { freeConfirmed: true }, groq: { freeConfirmed: true } } })
    expect(costClass('gemini', 'gemini-2.5-flash', confirmed)).toBe('free-confirmed')
    expect(costClass('gemini', 'gemini-2.5-pro', confirmed)).toBe('unknown')
    expect(costClass('groq', 'llama-3.3-70b-versatile', confirmed)).toBe('free-confirmed')
  })

  it('blocks paid and unknown while ZERO-COST is on, allows everything when off', () => {
    expect(costClass('deepseek', 'deepseek-chat', s)).toBe('paid')
    expect(costClass('anthropic', 'claude-haiku-5-5', s)).toBe('paid')
    expect(costClass('openai', 'gpt-4o-mini', s)).toBe('unknown')
    expect(costAllowed('paid', true)).toBe(false)
    expect(costAllowed('unknown', true)).toBe(false)
    expect(costAllowed('free-confirmed', true)).toBe(true)
    expect(costAllowed('local-free', true)).toBe(true)
    expect(costAllowed('paid', false)).toBe(true)
  })
})

describe('mergeSettings', () => {
  it('merges nested groups one level deep and validates the result', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { ai: { mode: 'local', numCtx: 999_999 }, voice: { rate: 1.5 } })
    expect(next.ai.mode).toBe('local')
    expect(next.ai.numCtx).toBe(131072)
    expect(next.ai.localModel).toBe(DEFAULT_SETTINGS.ai.localModel)
    expect(next.voice.rate).toBe(1.5)
    expect(next.voice.language).toBe('auto')
  })

  it('refuses an Ollama address that is not on this computer', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { ai: { ollamaUrl: 'http://evil.example:11434' } }).ai.ollamaUrl).toBe('http://127.0.0.1:11434')
    expect(mergeSettings(DEFAULT_SETTINGS, { ai: { ollamaUrl: 'http://localhost:11500' } }).ai.ollamaUrl).toBe('http://localhost:11500')
  })

  it('merges one provider without touching the others, and drops unknown providers', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { providers: { groq: { enabled: true }, bogus: { enabled: true } } } as never)
    expect(next.providers.groq.enabled).toBe(true)
    expect(next.providers.groq.model).toBe(DEFAULT_SETTINGS.providers.groq.model)
    expect(next.providers.gemini.enabled).toBe(false)
    expect('bogus' in next.providers).toBe(false)
  })

  it('ignores a cloud provider id it does not know', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { ai: { cloudProvider: 'nope' } } as never).ai.cloudProvider).toBeNull()
  })
})
