import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

// Stand-in services for end-to-end tests. They speak the same wire formats as the real
// Ollama API (NDJSON on /api/chat, OpenAI-style SSE on /v1/chat/completions).

interface Turn {
  role: string
  content: string
  images?: string[]
}

export interface FakeOllama {
  url: string
  chatBodies: { model: string; messages: Turn[] }[]
  close(): Promise<void>
}

async function rawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await rawBody(req)
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

/** The reply says what it saw, so tests can check prompts without a real model. */
function replyFor(messages: Turn[]): string {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
  if (system.includes('Amber automation planner')) {
    // Plan with a good step, a read-only command and two steps Amber must refuse.
    const folder = JSON.parse(system.match(/only use these folders: ("[^"]+")/)?.[1] ?? '"C:\\\\nowhere"') as string
    return `Here is the plan:\n\`\`\`json\n${JSON.stringify([
      { type: 'write_file', path: `${folder}\\todo.txt`, content: 'Buy milk', why: 'Create the to-do list' },
      { type: 'run_command', command: 'Get-ChildItem -Name', cwd: folder, why: 'Show the files' },
      { type: 'run_command', command: 'Get-ChildItem C:\\Windows\\System32', cwd: folder, why: 'Look at system files' },
      { type: 'open_url', url: 'javascript:alert(1)', why: 'Not a web page' },
    ])}\n\`\`\``
  }
  if (system.includes('You summarise documents')) return 'Summary: a short document about tomatoes.'
  const lastTurn = [...messages].reverse().find((m) => m.role === 'user')
  const last = lastTurn?.content ?? ''
  // Asked for maths: answer with an inline formula and a display formula.
  if (last.includes('maths please')) return String.raw`Echo: the area is $\pi r^2$ and a half is

$$\frac{1}{2}$$

It costs $5 and $10.`
  const pictures = lastTurn?.images?.length ?? 0
  const marks = [
    [pictures > 0, `${pictures} picture`],
    [system.includes('Study mode is on'), 'study'],
    [system.includes("Excerpts from the user's Obsidian notes"), 'notes'],
    [system.includes('kind="file"'), 'file'],
    [system.includes('kind="web"'), 'web'],
    [system.includes('Things the user asked you to remember'), 'memory'],
    [system.includes("The user's own instructions"), 'instructions'],
    [system.includes("part of the user's project"), 'project'],
  ]
    .filter(([seen]) => seen)
    .map(([, name]) => ` [${name} seen]`)
    .join('')
  // Cite the first passage / page when given, the way a real model is asked to.
  const cite = system.includes('id="S1"') ? ' [S1]' : system.includes('id="W1"') ? ' [W1]' : ''
  return `Echo: ${last}${marks}${cite}`
}

export async function startFakeOllama(): Promise<FakeOllama> {
  const chatBodies: FakeOllama['chatBodies'] = []
  const server: Server = createServer((req, res) => {
    void (async () => {
      const path = (req.url ?? '').split('?')[0]
      if (path === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-fake' }))
      if (path === '/api/ps') return res.end(JSON.stringify({ models: [] }))
      if (path === '/api/tags') {
        return res.end(
          JSON.stringify({ models: [{ name: 'fake:1b', size: 1_000_000, details: { family: 'fake', parameter_size: '1B', quantization_level: 'Q4_K_M' } }] }),
        )
      }
      if (path === '/api/show') {
        const b = (await body(req)) as { model?: string }
        // Models named think:* can reason before answering, like qwen3 or deepseek-r1; vision:* can see pictures.
        const capabilities = b.model?.startsWith('think') ? ['completion', 'thinking'] : b.model?.startsWith('vision') ? ['completion', 'vision'] : ['completion']
        return res.end(JSON.stringify({ details: { family: 'fake' }, capabilities }))
      }
      if (path === '/api/chat') {
        const b = (await body(req)) as { model: string; messages: Turn[]; think?: boolean }
        chatBodies.push(b)
        res.writeHead(200, { 'content-type': 'application/x-ndjson' })
        if (b.think) {
          for (const t of ['Adding ', 'two and two.']) res.write(`${JSON.stringify({ message: { content: '', thinking: t }, done: false })}\n`)
        }
        const words = replyFor(b.messages).split(/(?<= )/)
        for (const w of words) {
          res.write(`${JSON.stringify({ message: { content: w }, done: false })}\n`)
          await new Promise((r) => setTimeout(r, 20))
        }
        res.end(`${JSON.stringify({ done: true, eval_count: 10, eval_duration: 1e9 })}\n`)
        return
      }
      // A stand-in for DuckDuckGo's HTML results page, and the page it links to.
      if (path === '/search') {
        const query = new URLSearchParams(await rawBody(req)).get('q') ?? ''
        if (query.includes('humancheck')) {
          res.writeHead(202, { 'content-type': 'text/html' })
          return res.end('<p>Unfortunately, bots use DuckDuckGo too. Please complete the following challenge.</p>')
        }
        res.writeHead(200, { 'content-type': 'text/html' })
        const { port } = server.address() as AddressInfo
        return res.end(
          `<div class="result results_links web-result"><a class="result__a" href="http://127.0.0.1:${port}/page/delhi">New Delhi facts</a>` +
            `<a class="result__snippet" href="#">New Delhi is the capital.</a></div>`,
        )
      }
      // A stand-in for Wikipedia's API: search, then article intros.
      if (path === '/w/api.php') {
        const q = new URL(req.url ?? '', 'http://x').searchParams
        if (q.get('list') === 'search') return res.end(JSON.stringify({ query: { search: [{ title: 'Cricket World Cup' }] } }))
        return res.end(JSON.stringify({ query: { pages: { 1: { title: 'Cricket World Cup', extract: 'Australia won the 2023 Cricket World Cup, beating India in the final.' } } } }))
      }
      if (path === '/page/delhi') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end('<html><nav>Site menu</nav><h1>New Delhi</h1><p>New Delhi is the capital of India. The wider Delhi metro area is home to more than 30 million people, ' +
            'and the city hosts the national parliament, the president’s house and most government ministries along the Rajpath.</p></html>')
      }
      if (path === '/v1/chat/completions') {
        const b = (await body(req)) as { stream?: boolean; messages: Turn[] }
        const text = `Gateway OK (${replyFor(b.messages)})`
        if (!b.stream) {
          res.writeHead(200, { 'content-type': 'application/json' })
          return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }] }))
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
        return res.end('data: [DONE]\n\n')
      }
      res.statusCode = 404
      res.end('{}')
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    chatBodies,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

export async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return port
}

/**
 * A stand-in `hermes` command. `gateway run` serves the documented API server variables
 * (API_SERVER_PORT, API_SERVER_KEY) and, like real Hermes with a custom provider, sends its
 * model call to OPENAI_BASE_URL — which is Amber's gateway.
 */
export const FAKE_HERMES_SCRIPT = `
import { createServer } from 'node:http'
const [cmd] = process.argv.slice(2)
if (cmd === '--version') { console.log('Hermes Agent 0.0.0-fake'); process.exit(0) }
if (cmd === 'skills') { console.log('fake-skill   installed'); process.exit(0) }
if (cmd === 'cron') { console.log('No scheduled jobs'); process.exit(0) }
if (cmd === 'doctor') { console.log('HERMES_HOME=' + process.env.HERMES_HOME); process.exit(0) }
if (cmd !== 'gateway') process.exit(2)
const key = process.env.API_SERVER_KEY
const server = createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + key) { res.statusCode = 401; return res.end('{}') }
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: process.env.API_SERVER_MODEL_NAME }] }))
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = JSON.parse(Buffer.concat(chunks).toString())
  const upstream = await fetch(process.env.OPENAI_BASE_URL + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify({ model: 'amber', messages: body.messages, stream: false }),
  })
  const json = await upstream.json()
  const text = 'Hermes via gateway: ' + (json.choices?.[0]?.message?.content ?? 'HTTP ' + upstream.status)
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\\n\\n')
  res.end('data: [DONE]\\n\\n')
})
server.listen(Number(process.env.API_SERVER_PORT), process.env.API_SERVER_HOST)
`

/**
 * Marks a data folder as already set up, so the first-run setup does not cover the app in
 * tests about other features. (A settings file without `onboarded` counts as set up.)
 */
export async function skipSetup(dataDir: string): Promise<void> {
  await mkdir(dataDir, { recursive: true })
  if (!existsSync(join(dataDir, 'settings.json'))) await writeFile(join(dataDir, 'settings.json'), '{}')
}
