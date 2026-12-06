// Local passage retrieval for documents attached to a chat: section-bounded chunks ranked with BM25.
// Runs entirely in this process; no embeddings model or network is needed.

export interface Chunk {
  documentId: string;
  documentName: string;
  /** Ordinal of the section (page, slide, sheet…) the chunk came from. */
  page: number;
  /** Its real location, e.g. "p. 4", "slide 2", "sheet “Sales”, rows 2–40". */
  location: string;
  text: string;
}

export interface ScoredChunk extends Chunk {
  score: number;
}

/**
 * How the passages for one question were chosen:
 * - `all`: the documents are short enough to be sent whole;
 * - `matched`: the best keyword matches from longer documents;
 * - `overview`: nothing matched (e.g. "summarise this"), so the opening passages of each document.
 */
export type RetrievalMode = 'all' | 'matched' | 'overview';

export interface Retrieval {
  mode: RetrievalMode;
  passages: ScoredChunk[];
}

const STOPWORDS = new Set(
  'a an and are as at be but by can could did do does for from had has have how i if in into is it its me my of on or our so than that the their them then there these they this to was we were what when where which who why will with would you your about tell please explain does pdf document file page'.split(
    ' ',
  ),
);

/** A light English stem so "packing", "packed" and "packs" all match "pack". */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOPWORDS.has(t)).map(stem);
}

/** Splits one section's text into overlapping passages that never cross a section boundary. */
export function chunkSection(text: string, maxChars = 900, overlap = 150): string[] {
  const clean = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      const cut = Math.max(clean.lastIndexOf('. ', end), clean.lastIndexOf('\n', end), clean.lastIndexOf(' ', end));
      if (cut > start + maxChars / 2) end = cut + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}

/** Ranks passages for a question with BM25 and returns the best ones that fit `maxChars`, in reading order. */
export function retrievePassages(query: string, chunks: Chunk[], options: { maxChunks?: number; maxChars?: number } = {}): ScoredChunk[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || chunks.length === 0) return [];
  const k1 = 1.2;
  const b = 0.75;
  const docs = chunks.map((c) => tokenize(c.text));
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const term of terms) df.set(term, docs.filter((d) => d.includes(term)).length);

  const scored = chunks.map((chunk, i) => {
    const doc = docs[i] as string[];
    let score = 0;
    for (const term of terms) {
      const n = df.get(term) ?? 0;
      if (n === 0) continue;
      const tf = doc.filter((t) => t === term).length;
      if (tf === 0) continue;
      const idf = Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.length) / avgLen)));
    }
    return { chunk: { ...chunk, score }, index: i };
  });

  const maxChunks = options.maxChunks ?? 8;
  const maxChars = options.maxChars ?? 6000;
  const picked: { chunk: ScoredChunk; index: number }[] = [];
  let used = 0;
  for (const c of scored.filter((s) => s.chunk.score > 0).sort((x, y) => y.chunk.score - x.chunk.score)) {
    if (picked.length >= maxChunks) break;
    if (picked.length > 0 && used + c.chunk.text.length > maxChars) continue;
    picked.push(c);
    used += c.chunk.text.length;
  }
  return picked.sort((x, y) => x.index - y.index).map((p) => p.chunk);
}

/** The opening passages of each document, taken in turn until the budget is used. */
function openingPassages(chunks: Chunk[], maxChars: number): ScoredChunk[] {
  const byDoc = new Map<string, number[]>();
  chunks.forEach((c, i) => byDoc.set(c.documentId, [...(byDoc.get(c.documentId) ?? []), i]));
  const lists = [...byDoc.values()];
  const picked = new Set<number>();
  let used = 0;
  for (let round = 0; ; round++) {
    let added = false;
    for (const list of lists) {
      const index = list[round];
      if (index === undefined) continue;
      const text = (chunks[index] as Chunk).text;
      if (picked.size > 0 && used + text.length > maxChars) continue;
      picked.add(index);
      used += text.length;
      added = true;
    }
    if (!added) break;
  }
  return [...picked].sort((a, b) => a - b).map((i) => ({ ...(chunks[i] as Chunk), score: 0 }));
}

/** Everyday words (already stemmed) that say nothing about whether a message concerns a document. */
const COMMON_WORDS = new Set(
  (
    'time day year week month today tomorrow yesterday people person way thing man woman child world life hand part place work case point number ' +
    'make get go know take see come think look want give use find ask seem feel try leave call need help write tell say show start stop ' +
    'good new first last long great little own other old right big high low different small large next early young important few bad same able ' +
    'one two three four five ten hundred line word sentence should much many more most some any all also just now very really well ' +
    'friend family mother father brother sister birthday wish love happy hello hi thank thanks please sorry ok okay yes no ' +
    'calculate plus minus multiply divide equal answer question'
  )
    .split(' ')
    .map((w) => tokenize(w)[0] ?? w),
);

/** Words that show a message refers to the attached files (English and common Hinglish). */
const DOCUMENT_WORDS =
  /\b(pdfs?|documents?|docs?|docx|files?|attach\w*|upload\w*|this|these|above|summar\w*|explain\w*|pages?|slides?|sheets?|spreadsheet|workbook|tables?|rows?|columns?|sections?|chapters?|paragraphs?|reports?|presentation|notes|letter|policy|form|according|mentioned|isme|ismein|isse|yeh|ye)\b/i;

/** Asking for a quiz, flashcards or practice questions (the passages should cover the whole document). */
export const QUIZ_WORDS = /\b(quiz\w*|flash ?cards?|test me|mcqs?|practice questions?|revis(e|ion)|exam questions?)\b/i;

/**
 * Passages spread evenly through the documents, for quizzes and flashcards: questions should
 * cover the whole file, not only its opening pages.
 */
export function spreadPassages(chunks: Chunk[], maxChars: number): ScoredChunk[] {
  if (chunks.length === 0) return [];
  const total = chunks.reduce((sum, c) => sum + c.text.length, 0);
  if (total <= maxChars) return chunks.map((c) => ({ ...c, score: 0 }));
  const count = Math.max(1, Math.floor(maxChars / (total / chunks.length)));
  const step = chunks.length / count;
  const picked: ScoredChunk[] = [];
  let used = 0;
  for (let k = 0; k < count; k++) {
    const chunk = chunks[Math.floor(k * step)] as Chunk;
    if (picked.length > 0 && used + chunk.text.length > maxChars) break;
    picked.push({ ...chunk, score: 0 });
    used += chunk.text.length;
  }
  return picked;
}

/**
 * Decides locally whether a message is about the attached documents: it names them ("this pdf",
 * "summarise", "the table"…), most of its words appear in them, or it is a short follow-up to an
 * answer that cited them. Other messages are answered as ordinary chat, without excerpts, so small
 * models do not answer "15 × 4" with "the documents do not say".
 */
export function isAboutDocuments(message: string, chunks: Chunk[], followsDocumentAnswer: boolean): boolean {
  if (DOCUMENT_WORDS.test(message)) return true;
  // Only distinctive words decide; everyday words ("time", "write", "friend") appear in most documents.
  const terms = [...new Set(tokenize(message))].filter((t) => !/^\d+$/.test(t) && !COMMON_WORDS.has(t));
  if (followsDocumentAnswer && message.split(/\s+/).length <= 12) return true;
  if (terms.length === 0) return false;
  const vocabulary = new Set(chunks.flatMap((c) => tokenize(c.text)));
  const found = terms.filter((t) => vocabulary.has(t)).length;
  return found >= 1 && found / terms.length >= 0.5;
}

/**
 * Checks the model's [S<n>] citations against the passages it was given. A tag on a sentence whose
 * words clearly come from a different passage is corrected to that passage, and tags for passages
 * that were never provided are removed, so the Sources line always points at the real location.
 */
export function verifyCitations(answer: string, passageCount: number, passageTexts: string[]): string {
  const passageTokens = passageTexts.map((t) => new Set(tokenize(t)));
  const support = (words: string[], index: number) => words.filter((w) => passageTokens[index]?.has(w)).length / words.length;
  // Sentences (or list lines) ending with one or more tags.
  return answer.replace(/([^\n.!?]*?[^\s[.!?])([.!?]?\s*(?:\[S\d+\]\s*)+)/g, (whole, sentence: string, tags: string) => {
    const words = tokenize(sentence);
    const fixed = tags.replace(/\[S(\d+)\]/g, (tag, n: string) => {
      const index = Number(n) - 1;
      if (index < 0 || index >= passageCount) return '';
      if (words.length < 3) return tag;
      const cited = support(words, index);
      let best = index;
      for (let i = 0; i < passageCount; i++) if (support(words, i) > support(words, best)) best = i;
      return best !== index && support(words, best) >= 0.6 && cited < support(words, best) * 0.5 ? `[S${best + 1}]` : tag;
    });
    return fixed === tags ? whole : `${sentence}${fixed}`;
  });
}

/**
 * Chooses the passages to send with a question. Short documents go whole, so questions such as
 * "summarise this" or "what is this about?" always see the text; longer ones are searched.
 */
export function selectPassages(questions: string[], chunks: Chunk[], maxChars: number): Retrieval {
  if (chunks.length === 0) return { mode: 'all', passages: [] };
  const total = chunks.reduce((sum, c) => sum + c.text.length, 0);
  if (total <= maxChars) return { mode: 'all', passages: chunks.map((c) => ({ ...c, score: 0 })) };
  // Follow-ups like "explain that more" lean on the previous question's terms.
  for (let n = 1; n <= questions.length; n++) {
    const passages = retrievePassages(questions.slice(-n).join('\n'), chunks, { maxChars, maxChunks: 12 });
    if (passages.length > 0) return { mode: 'matched', passages };
    if (n === 2) break;
  }
  return { mode: 'overview', passages: openingPassages(chunks, maxChars) };
}
