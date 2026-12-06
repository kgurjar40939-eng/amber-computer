import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatWithTools, type ToolSpec } from '../src/main/ai/toolChat'

const tools: ToolSpec[] = [{ name: 'get_today', description: 'Simulated date', parameters: { type: 'object', properties: {} } }]
const reply = (model: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_today', arguments: '{}' } }] } }], usage: { prompt_tokens: 10, completion_tokens: 2 }, model }), { status: 200 })
const limited = () => new Response(JSON.stringify({ error: { message: 'quota' } }), { status: 429 })

afterEach(() => vi.unstubAllGlobals())

describe('chatWithTools', () => {
  it('retries Gemini once after a 429, then falls back to Groq', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      return url.includes('groq') ? reply('groq') : limited()
    })
    const lines: string[] = []
    const result = await chatWithTools([{ role: 'user', content: 'today?' }], tools, { keys: { gemini: 'g', groq: 'q' }, retryDelayMs: 0, log: (l) => lines.push(l) })
    expect(urls.filter((u) => u.includes('googleapis'))).toHaveLength(2)
    expect(result.provider).toBe('groq')
    expect(result.message.tool_calls?.[0].function.name).toBe('get_today')
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 2 })
    expect(lines.at(-1)).toContain('Groq fallback')
  })

  it('keeps a photo on Gemini instead of sending it to a model that cannot see it', async () => {
    vi.stubGlobal('fetch', async () => limited())
    await expect(
      chatWithTools([{ role: 'user', content: 'read', images: [{ mime: 'image/png', data: 'AAAA' }] }], tools, { keys: { gemini: 'g', groq: 'q' }, retryDelayMs: 0 }),
    ).rejects.toThrow(/429/)
  })
})
