import { describe, expect, it } from 'vitest'
import { parseRelease } from '../src/main/ai/ollamaInstall'
import { decodeEntities, htmlToText, isHumanCheck, keywordQuery, parseDuckDuckGo } from '../src/main/ai/webSearch'
import { validateDocument } from '../src/main/chat/documents'
import { citedTags } from '../src/main/chat/prompt'
import { isAboutDocuments, selectPassages, verifyCitations, type Chunk } from '../src/main/chat/retrieval'
import { ThinkSplitter } from '../src/main/chat/text'

describe('ThinkSplitter', () => {
  const run = (chunks: string[]): { reasoning: string; content: string } => {
    const s = new ThinkSplitter()
    let reasoning = ''
    let content = ''
    for (const c of [...chunks.map((c) => s.push(c)), s.end()]) {
      reasoning += c.reasoning
      content += c.content
    }
    return { reasoning, content }
  }

  it('separates a leading think block, even when the tags are split across chunks', () => {
    expect(run(['<thi', 'nk>Let me ', 'add them.</th', 'ink>\n\nThe answer is 4.'])).toEqual({ reasoning: 'Let me add them.', content: 'The answer is 4.' })
  })

  it('leaves ordinary replies alone', () => {
    expect(run(['Hello', ' there <b>'])).toEqual({ reasoning: '', content: 'Hello there <b>' })
  })

  it('keeps reasoning when the reply stops mid-thought', () => {
    expect(run(['<think>still thinking'])).toEqual({ reasoning: 'still thinking', content: '' })
  })
})

describe('web search parsing', () => {
  const page = `
    <div class="result results_links results_links_deep result--ad"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Buy now</a></div>
    <div class="result results_links results_links_deep web-result"><h2><a rel="nofollow" class="result__a" href="https://en.wikipedia.org/wiki/New_Delhi">New <b>Delhi</b> - Wikipedia</a></h2>
      <a class="result__snippet" href="x">New Delhi is the capital of India &amp; part of the NCT.</a></div>
    <div class="result results_links web-result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.britannica.com%2Fplace%2FNew-Delhi&amp;rut=1">Britannica</a></div>`

  it('reads titles, addresses and snippets, skipping ads and unwrapping redirects', () => {
    expect(parseDuckDuckGo(page)).toEqual([
      { title: 'New Delhi - Wikipedia', url: 'https://en.wikipedia.org/wiki/New_Delhi', snippet: 'New Delhi is the capital of India & part of the NCT.' },
      { title: 'Britannica', url: 'https://www.britannica.com/place/New-Delhi', snippet: '' },
    ])
  })

  it('keeps a result that starts the page', () => {
    const page = '<div class="result results_links"><a class="result__a" href="https://example.org/a">A</a></div>'
    expect(parseDuckDuckGo(page)).toEqual([{ title: 'A', url: 'https://example.org/a', snippet: '' }])
  })

  it('searches Wikipedia with the key words of a question', () => {
    expect(keywordQuery('Who won the most recent Cricket World Cup final, and against whom?')).toBe('won most recent Cricket World Cup final')
    expect(keywordQuery('What is C++ used for?')).toBe('C++ used')
    expect(keywordQuery('who is it?')).toBe('who is it?')
  })

  it('recognises a "prove you are human" page instead of reading it as no results', () => {
    expect(isHumanCheck(202, '')).toBe(true)
    expect(isHumanCheck(200, '<p>Unfortunately, bots use DuckDuckGo too. Please complete the following challenge</p>')).toBe(true)
    expect(isHumanCheck(200, '<div class="result"><a class="result__a" href="https://x.org">X</a></div>')).toBe(false)
  })

  it('turns a page into readable text without scripts or menus', () => {
    const text = htmlToText('<html><nav>Menu</nav><script>var x=1</script><h1>Title</h1><p>First &amp; second</p><footer>©</footer></html>')
    expect(text).toBe('Title\n\nFirst & second')
    expect(decodeEntities('&#8377; &quot;ok&quot; &#x2014;')).toBe('₹ "ok" —')
  })
})

describe('citations', () => {
  const chunks: Chunk[] = [
    { documentId: 'd', documentName: 'garden.docx', page: 1, location: 'section 1', text: 'Plant the tomatoes beside the lavender in March.' },
    { documentId: 'd', documentName: 'garden.docx', page: 2, location: 'section 2', text: 'Water the roses every morning before work.' },
  ]

  it('lists the tags a reply used, in order', () => {
    expect(citedTags('Plant in March [S2]. Water daily [S1][S2]. See [W3].', 'S')).toEqual([2, 1])
    expect(citedTags('See [W3].', 'W')).toEqual([3])
  })

  it('corrects a tag that clearly points at the wrong passage', () => {
    expect(verifyCitations('Plant the tomatoes beside the lavender in March [S2].', 2, chunks.map((c) => c.text))).toBe(
      'Plant the tomatoes beside the lavender in March [S1].',
    )
    expect(verifyCitations('Something [S9].', 2, chunks.map((c) => c.text))).toBe('Something .')
  })

  it('only treats questions about the documents as document questions', () => {
    expect(isAboutDocuments('summarise this', chunks, false)).toBe(true)
    expect(isAboutDocuments('when should I plant tomatoes?', chunks, false)).toBe(true)
    expect(isAboutDocuments('what is 15 times 4?', chunks, false)).toBe(false)
  })

  it('sends short documents whole and searches long ones', () => {
    expect(selectPassages(['roses'], chunks, 10_000).mode).toBe('all')
    const long = Array.from({ length: 40 }, (_, i) => ({ ...chunks[i % 2], page: i, location: `section ${i}`, text: `${chunks[i % 2].text} filler `.repeat(10) }))
    const picked = selectPassages(['water the roses'], long, 1500)
    expect(picked.mode).toBe('matched')
    expect(picked.passages.every((p) => p.text.includes('roses'))).toBe(true)
  })
})

describe('validateDocument', () => {
  it('accepts a well-formed document and cleans its name', () => {
    const doc = validateDocument({ name: 'C:\\secret\\Report.docx', kind: 'docx', unitCount: 2, sections: [{ page: 1, location: 'section 1', text: 'Hello' }] })
    expect(doc.name).toBe('Report.docx')
    expect(doc.sections).toHaveLength(1)
  })

  it('refuses unknown types and empty documents', () => {
    expect(() => validateDocument({ name: 'a.exe', kind: 'exe', sections: [{ text: 'x' }] })).toThrow(/unsupported/)
    expect(() => validateDocument({ name: 'a.pdf', kind: 'pdf', sections: [{ text: '   ' }] })).toThrow(/no readable text/)
  })
})

describe('Ollama release check', () => {
  const asset = { name: 'OllamaSetup.exe', size: 1000, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: 'https://github.com/ollama/ollama/releases/download/v0.41.0/OllamaSetup.exe' }

  it('accepts the official installer and reads its checksum', () => {
    expect(parseRelease({ tag_name: 'v0.41.0', assets: [asset] })).toEqual({ version: '0.41.0', url: asset.browser_download_url, size: 1000, sha256: 'a'.repeat(64) })
  })

  it('refuses downloads from anywhere else, and drafts', () => {
    expect(() => parseRelease({ tag_name: 'v0.41.0', assets: [{ ...asset, browser_download_url: 'https://evil.example/OllamaSetup.exe' }] })).toThrow(/official/)
    expect(() => parseRelease({ tag_name: 'v0.41.0', draft: true, assets: [asset] })).toThrow()
  })
})
