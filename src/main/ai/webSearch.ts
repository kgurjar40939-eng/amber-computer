import { app } from 'electron'
import { logActivity } from '../storage/db'
import { getSecret } from '../storage/secrets'
import { getSettings } from '../storage/settings'

// Free web search for questions that need current information. Only used when you switch it on
// for a message. DuckDuckGo needs no account (Wikipedia is the fallback); Tavily needs a free key
// and gives the most reliable results. Amber identifies itself honestly as "Amber".

export interface WebPage {
  title: string
  url: string
  /** The page text Amber read (or the search snippet if the page could not be read). */
  text: string
}

export const TAVILY_SECRET = 'web:tavily'
const MAX_PAGES = 4
const PAGE_CHARS = 2500

const userAgent = (): string => `Amber/${app.getVersion()} (personal desktop assistant)`

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'", '#x2F': '/' }
export function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Readable text from an HTML page: scripts, styles, menus and footers removed. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|nav|header|footer|form|aside|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/?(br|p|div|li|h[1-6]|tr|section|article)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const stripTags = (s: string): string => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

export interface WebSearchResult {
  pages: WebPage[]
  /** Said under the answer when the search was weaker than usual. */
  note: string | null
}

const QUESTION_WORDS = new Set(
  ('a an and are as at be been but by can could did do does for from had has have how i in is it its me my of on or please should tell ' +
    'that the their them these this those to was were what when where which who whom whose why will with would you your about against')
    .split(' '),
)

/** Key words of a question, for search engines that match words rather than understand questions. */
export function keywordQuery(question: string): string {
  const words = question
    .replace(/[^\p{L}\p{N}'+#.-]+/gu, ' ')
    .split(' ')
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter((w) => w && !QUESTION_WORDS.has(w.toLowerCase()))
  return words.length ? words.join(' ') : question.trim()
}

/** DuckDuckGo sometimes asks for a "prove you're human" check. Amber never tries to get past it. */
export function isHumanCheck(status: number, html: string): boolean {
  return status === 202 || /bots use DuckDuckGo too|anomaly-modal|complete the following challenge/i.test(html)
}

/** Results from DuckDuckGo's plain HTML page (ads skipped). */
export function parseDuckDuckGo(html: string): { title: string; url: string; snippet: string }[] {
  const out: { title: string; url: string; snippet: string }[] = []
  // Each piece starts at a result; whatever came before the first result is not one.
  const blocks = html.split(/(?=<div[^>]+class="[^"]*\bresult\b)/i).filter((b) => /^<div/i.test(b))
  for (const block of blocks) {
    if (/result--ad/.test(block.slice(0, 300))) continue
    const link = block.match(/<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!link) continue
    let url = decodeEntities(link[1])
    // Older pages wrap links in a redirect: //duckduckgo.com/l/?uddg=<real address>
    const redirect = url.match(/[?&]uddg=([^&]+)/)
    if (redirect) url = decodeURIComponent(redirect[1])
    if (url.startsWith('//')) url = `https:${url}`
    if (!/^https?:\/\//i.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue
    const snippet = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i)
    out.push({ title: stripTags(link[2]), url, snippet: snippet ? stripTags(snippet[1]) : '' })
  }
  return out
}

async function get(url: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': userAgent(), 'accept-language': 'en', ...(init.headers ?? {}) },
  })
}

async function searchDuckDuckGo(query: string): Promise<{ title: string; url: string; snippet: string }[]> {
  // Automated tests (unpackaged build only) point this at a local stand-in.
  const endpoint = (!app.isPackaged && process.env.AMBER_TEST_SEARCH_URL) || 'https://html.duckduckgo.com/html/'
  const response = await get(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ q: query }).toString(),
  })
  const html = await response.text()
  if (isHumanCheck(response.status, html)) throw new Error('DuckDuckGo asked for a human check')
  if (!response.ok) throw new Error(`DuckDuckGo answered ${response.status}`)
  return parseDuckDuckGo(html)
}

/** Wikipedia's search, then the opening section of each article as plain text. */
async function searchWikipedia(question: string): Promise<WebPage[]> {
  const base = (!app.isPackaged && process.env.AMBER_TEST_WIKIPEDIA_URL) || 'https://en.wikipedia.org/w/api.php'
  const api = `${base}?format=json&utf8=1&action=query`
  const found = await get(`${api}&list=search&srlimit=${MAX_PAGES}&srsearch=${encodeURIComponent(keywordQuery(question))}`)
  if (!found.ok) throw new Error(`Wikipedia answered ${found.status}`)
  const titles = (((await found.json()) as { query?: { search?: { title: string }[] } }).query?.search ?? []).map((r) => r.title)
  if (titles.length === 0) return []
  const read = await get(`${api}&prop=extracts&exintro=1&explaintext=1&exlimit=max&titles=${encodeURIComponent(titles.join('|'))}`)
  const pages = read.ok ? (((await read.json()) as { query?: { pages?: Record<string, { title: string; extract?: string }> } }).query?.pages ?? {}) : {}
  const extracts = new Map(Object.values(pages).map((p) => [p.title, p.extract ?? '']))
  // Keep the search's order: the best match first.
  return titles.map((title) => ({
    title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
    text: (extracts.get(title) ?? '').slice(0, PAGE_CHARS),
  }))
}

async function searchTavily(query: string, key: string): Promise<WebPage[]> {
  const response = await get(
    'https://api.tavily.com/search',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: MAX_PAGES, search_depth: 'basic' }),
    },
    15_000,
  )
  if (response.status === 401 || response.status === 403) throw new Error('Tavily did not accept the API key')
  if (response.status === 429 || response.status === 432) throw new Error('Tavily’s free monthly searches are used up')
  if (!response.ok) throw new Error(`Tavily answered ${response.status}`)
  const json = (await response.json()) as { results?: { title?: string; url?: string; content?: string }[] }
  return (json.results ?? [])
    .filter((r) => typeof r.url === 'string' && /^https?:\/\//.test(r.url))
    .map((r) => ({ title: r.title ?? r.url!, url: r.url!, text: (r.content ?? '').slice(0, PAGE_CHARS) }))
}

/** Reads a result page's text; on any problem the search snippet is used instead. */
async function readPage(result: { title: string; url: string; snippet: string }): Promise<WebPage> {
  try {
    const response = await get(result.url, {}, 7000)
    const type = response.headers.get('content-type') ?? ''
    const length = Number(response.headers.get('content-length') ?? 0)
    if (!response.ok || !type.includes('text/html') || length > 3_000_000) throw new Error('not readable')
    const text = htmlToText((await response.text()).slice(0, 1_500_000))
    return { title: result.title, url: result.url, text: (text.length > 200 ? text : result.snippet).slice(0, PAGE_CHARS) }
  } catch {
    return { title: result.title, url: result.url, text: result.snippet }
  }
}

const WIKIPEDIA_ONLY =
  "Only Wikipedia was searched, because DuckDuckGo didn't give results this time. For reliable web search, add a free Tavily key in Settings › AI models."

/**
 * Searches the web for a question and reads the top pages. For a temporary chat (`unlogged`),
 * the activity log notes the search but not the question.
 */
export async function webSearch(question: string, unlogged = false): Promise<WebSearchResult> {
  const query = question.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!query) return { pages: [], note: null }
  const key = getSettings().web.provider === 'tavily' ? await getSecret(TAVILY_SECRET) : null
  logActivity('web', `Searched the web${key ? ' (Tavily)' : ''}: ${unlogged ? 'a question from a temporary chat' : query}`)
  if (key) return { pages: await searchTavily(query, key), note: null }
  let results: { title: string; url: string; snippet: string }[] = []
  try {
    results = await searchDuckDuckGo(query)
  } catch (e) {
    logActivity('web', `DuckDuckGo: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (results.length > 0) return { pages: await Promise.all(results.slice(0, MAX_PAGES).map(readPage)), note: null }
  const pages = (await searchWikipedia(query)).filter((p) => p.text.trim())
  if (pages.length === 0) throw new Error('the web search found nothing for this question')
  return { pages, note: WIKIPEDIA_ONLY }
}
