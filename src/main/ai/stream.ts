// Streaming parsers shared by every provider: Ollama speaks NDJSON, the cloud speaks SSE.

/** Splits a byte stream into lines, handling chunks that end mid-line or mid-character. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index: number
      while ((index = buffer.indexOf('\n')) >= 0) {
        yield buffer.slice(0, index).replace(/\r$/, '')
        buffer = buffer.slice(index + 1)
      }
    }
    buffer += decoder.decode()
    if (buffer) yield buffer.replace(/\r$/, '')
  } finally {
    reader.releaseLock()
  }
}

/** One JSON object per line. Blank lines are skipped. */
export async function* ndjson<T = unknown>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  for await (const line of lines(body)) {
    const text = line.trim()
    if (text) yield JSON.parse(text) as T
  }
}

export interface SseMessage {
  event: string | null
  data: string
}

/** Server-sent events: `event:` and `data:` fields, messages separated by a blank line. */
export async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  let event: string | null = null
  let data: string[] = []
  for await (const line of lines(body)) {
    if (line === '') {
      if (data.length) yield { event, data: data.join('\n') }
      event = null
      data = []
      continue
    }
    if (line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    let value = colon < 0 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') data.push(value)
    else if (field === 'event') event = value
  }
  if (data.length) yield { event, data: data.join('\n') }
}
