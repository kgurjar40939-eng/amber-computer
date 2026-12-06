import { CODE_EXTENSIONS, MAX_DOCUMENT_BYTES, MAX_DOCUMENT_SECTIONS, MAX_SECTION_TEXT_CHARS, SUPPORTED_FORMATS } from './documents';
import type { DocumentSection, ExtractedDocument } from './types';

// The document reader, shared by the Chat screen (in the window) and the agent (plain Node).
// The caller passes an XML parser (the browser's DOMParser, or @xmldom/xmldom in Node) and a PDF
// reader (pdf.js runs in Node).
//
// Reads documents entirely on this PC. The file type is recognised from its
// content (not only its name); programs, scripts and archives are never treated as documents.
// Word, PowerPoint and Excel files are ZIP packages of XML, unpacked here with DecompressionStream
// (built into browsers and Node), so no network access is needed.

/** A problem with the file itself, shown to the user as-is. */
export class DocumentReadError extends Error {}

export class DocumentCancelledError extends Error {
  constructor() {
    super('Cancelled.');
  }
}

/** The parts of the DOM the reader uses, so browser elements and xmldom elements both fit. */
export interface XmlAttr {
  localName: string | null;
  namespaceURI: string | null | undefined;
  value: string;
}
export interface XmlElement {
  nodeType: number;
  localName: string | null;
  textContent: string | null;
  childNodes: ArrayLike<XmlElement>;
  parentNode: XmlElement | null;
  attributes: ArrayLike<XmlAttr>;
  getElementsByTagNameNS(namespace: string, localName: string): ArrayLike<XmlElement>;
  getElementsByTagName(name: string): ArrayLike<XmlElement>;
}
export interface XmlDocument extends XmlElement {
  documentElement: XmlElement;
}
type Document = XmlDocument;
type Element = XmlElement;

export interface ReaderEnv {
  /** Parses XML text (DOMParser in the window, xmldom in Node). */
  parseXml(text: string): XmlDocument;
  /** Reads a PDF's text page by page (pdf.js in Node). */
  readPdf(): Promise<ExtractedDocument>;
  /** The browser says the file is text (File.type starts with "text/"). */
  looksLikeText?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Element children only (xmldom has no .children). */
const kids = (el: Element): Element[] => Array.from(el.childNodes).filter((n) => n.nodeType === 1);
/** The parent element, or null (xmldom has no .parentElement). */
const parentOf = (el: Element): Element | null => (el.parentNode && el.parentNode.nodeType === 1 ? el.parentNode : null);

const UNSUPPORTED = `Amber can read ${SUPPORTED_FORMATS}. This file type is not supported.`;
const OLE_OFFICE =
  'This is a password-protected Office file, or an old .doc/.xls/.ppt file. Save it without a password as .docx, .xlsx or .pptx and attach it again.';
const TEXT_EXTENSIONS = new Set(['', 'txt', 'text', 'md', 'markdown', 'csv', 'tsv']);
const MAX_TEXT_BYTES = 20 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024;
const MAX_SHEET_CELLS = 500_000;
/** Target size of one block of table rows, so each block stays a single searchable passage. */
const TABLE_BLOCK_CHARS = 850;
const TEXT_BLOCK_LINES = 60;
const TEXT_BLOCK_CHARS = 3000;

function extensionOf(name: string): string {
  const match = /\.([^.\\/\s]{1,10})$/.exec(name);
  return match ? (match[1] as string).toLowerCase() : '';
}

function startsWith(data: Uint8Array, bytes: number[]): boolean {
  return bytes.every((b, i) => data[i] === b);
}

const check = (signal: AbortSignal) => {
  if (signal.aborted) throw new DocumentCancelledError();
};

/** Adds a section, splitting text that is longer than one section may be. */
function pushSection(sections: DocumentSection[], page: number, location: string, text: string): void {
  const clean = text.trim();
  if (!clean) return;
  if (clean.length <= MAX_SECTION_TEXT_CHARS) {
    sections.push({ page, location, text: clean });
    return;
  }
  for (let i = 0, part = 1; i < clean.length; i += MAX_SECTION_TEXT_CHARS, part++) {
    sections.push({ page, location: `${location} (part ${part})`, text: clean.slice(i, i + MAX_SECTION_TEXT_CHARS) });
  }
}

/** Reads a document from its bytes. `name` is only used for its extension. */
export async function extractFromBytes(name: string, data: Uint8Array, env: ReaderEnv): Promise<ExtractedDocument> {
  const signal = env.signal ?? new AbortController().signal;
  const onProgress = env.onProgress ?? (() => undefined);
  const parseXml = env.parseXml;
  if (data.length === 0) throw new DocumentReadError('This file is empty.');
  if (data.length > MAX_DOCUMENT_BYTES) throw new DocumentReadError(`Files are limited to ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB.`);
  const ext = extensionOf(name);
  const head = new TextDecoder('latin1').decode(data.subarray(0, 1024));

  let result: ExtractedDocument;
  if (head.includes('%PDF-')) {
    result = await env.readPdf();
  } else if (startsWith(data, [0x50, 0x4b, 0x03, 0x04])) {
    const zip = openZip(data);
    if (zip.has('word/document.xml')) result = await readDocx(zip, parseXml, signal);
    else if (zip.has('ppt/presentation.xml')) result = await readPptx(zip, parseXml, onProgress, signal);
    else if (zip.has('xl/workbook.xml')) result = await readXlsx(zip, parseXml, onProgress, signal);
    else throw new DocumentReadError(['docx', 'pptx', 'xlsx'].includes(ext) ? 'This file is damaged or is not a valid Office file.' : UNSUPPORTED);
  } else if (startsWith(data, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new DocumentReadError(OLE_OFFICE);
  } else if (head.trimStart().startsWith('{\\rtf')) {
    result = textResult('rtf', rtfToText(new TextDecoder('latin1').decode(data)));
  } else if (ext === 'pdf') {
    throw new DocumentReadError('This file is damaged or is not a valid PDF.');
  } else if (['docx', 'pptx', 'xlsx', 'rtf'].includes(ext)) {
    throw new DocumentReadError(`This file is damaged or is not a valid .${ext} file.`);
  } else if (TEXT_EXTENSIONS.has(ext) || CODE_EXTENSIONS.has(ext) || env.looksLikeText) {
    if (data.length > MAX_TEXT_BYTES) throw new DocumentReadError(`Text files are limited to ${MAX_TEXT_BYTES / 1024 / 1024} MB.`);
    const text = decodeText(data);
    if (ext === 'csv' || ext === 'tsv') result = readCsv(text, ext === 'tsv' ? '\t' : null);
    else result = textResult(ext === 'md' || ext === 'markdown' || /^#{1,6} \S/m.test(text.slice(0, 4000)) ? 'markdown' : 'text', text);
  } else {
    throw new DocumentReadError(UNSUPPORTED);
  }

  check(signal);
  if (result.sections.length === 0) throw new DocumentReadError('No readable text was found in this file.');
  if (result.sections.length > MAX_DOCUMENT_SECTIONS) throw new DocumentReadError('This file is too large for Amber to index. Try a smaller document.');
  onProgress(1);
  return result;
}

// Plain text, Markdown and RTF --------------------------------------------------------------

export function decodeText(data: Uint8Array): string {
  let text: string;
  if (startsWith(data, [0xff, 0xfe])) text = new TextDecoder('utf-16le').decode(data.subarray(2));
  else if (startsWith(data, [0xfe, 0xff])) text = new TextDecoder('utf-16be').decode(data.subarray(2));
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      text = new TextDecoder('windows-1252').decode(data);
    }
  }
  // Binary files (images, programs) contain NUL characters; text does not.
  if (text.includes('\u0000')) throw new DocumentReadError(UNSUPPORTED);
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Splits text into blocks of lines; Markdown blocks also start at each heading and are labelled with it. */
function textResult(kind: 'text' | 'markdown' | 'rtf', text: string): ExtractedDocument {
  const lines = text.split('\n');
  const sections: DocumentSection[] = [];
  let heading: string | null = null;
  let start = 0;
  let chars = 0;
  let inFence = false;
  const flush = (end: number) => {
    if (end > start) {
      const range = end - start === 1 ? `line ${start + 1}` : `lines ${start + 1}–${end}`;
      pushSection(sections, sections.length + 1, heading ? `“${heading}”, ${range}` : range, lines.slice(start, end).join('\n'));
    }
    start = end;
    chars = 0;
  };
  lines.forEach((line, i) => {
    if (kind === 'markdown' && /^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const match = kind === 'markdown' && !inFence ? /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (match) {
      flush(i);
      heading = (match[1] as string).slice(0, 70);
    } else if (i - start >= TEXT_BLOCK_LINES || chars >= TEXT_BLOCK_CHARS) {
      flush(i);
    }
    chars += line.length + 1;
  });
  flush(lines.length);
  return { kind, unitCount: lines.length, sections };
}

const RTF_SKIP = new Set(
  'fonttbl colortbl stylesheet info pict object themedata colorschememapping latentstyles datastore xmlnsdecl listtable listoverridetable rsidtbl generator header headerl headerr headerf footer footerl footerr footerf fldinst filetbl revtbl pgdsctbl mmathPr wgrsptbl protusertbl bkmkstart bkmkend'.split(
    ' ',
  ),
);
const RTF_SYMBOLS: Record<string, string> = {
  par: '\n',
  line: '\n',
  sect: '\n\n',
  page: '\n\n',
  row: '\n',
  cell: ' | ',
  tab: '\t',
  emdash: '—',
  endash: '–',
  bullet: '•',
  lquote: '‘',
  rquote: '’',
  ldblquote: '“',
  rdblquote: '”',
};

/** Extracts the visible text of an RTF document (formatting, fonts, pictures and fields are dropped). */
export function rtfToText(src: string): string {
  const cp1252 = new TextDecoder('windows-1252');
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let pending = 0; // fallback characters to drop after a \u escape
  let out = '';
  let i = 0;
  const emit = (text: string) => {
    if (pending > 0) pending--;
    else if (!skip) out += text;
  };
  while (i < src.length) {
    const ch = src[i] as string;
    if (ch === '{') {
      stack.push({ skip, uc });
      i++;
    } else if (ch === '}') {
      const state = stack.pop();
      if (state) ({ skip, uc } = state);
      i++;
    } else if (ch === '\\') {
      const next = src[i + 1] ?? '';
      if (next === '\\' || next === '{' || next === '}') {
        emit(next);
        i += 2;
      } else if (next === '*') {
        skip = true;
        i += 2;
      } else if (next === "'") {
        const code = parseInt(src.slice(i + 2, i + 4), 16);
        if (!Number.isNaN(code)) emit(cp1252.decode(Uint8Array.of(code)));
        i += 4;
      } else if (next === '~') {
        emit(' ');
        i += 2;
      } else if (next === '\n' || next === '\r') {
        emit('\n');
        i += 2;
      } else if (/[a-zA-Z]/.test(next)) {
        const match = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i + 1, i + 50)) as RegExpExecArray;
        const word = match[1] as string;
        const param = match[2] === undefined ? null : Number(match[2]);
        i += 1 + match[0].length;
        if (RTF_SKIP.has(word)) skip = true;
        else if (word === 'u' && param !== null) {
          if (!skip) out += String.fromCharCode(param < 0 ? param + 65536 : param);
          pending = uc;
        } else if (word === 'uc' && param !== null) uc = param;
        else if (RTF_SYMBOLS[word] && !skip) out += RTF_SYMBOLS[word];
      } else {
        i += 2; // other control symbols (\- \_ \:) carry no visible text
      }
    } else if (ch === '\r' || ch === '\n') {
      i++;
    } else {
      emit(ch);
      i++;
    }
  }
  return out
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Tables (CSV and Excel) --------------------------------------------------------------------

function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

interface TableRow {
  num: number;
  cells: string[];
}

/**
 * Turns rows into blocks of about TABLE_BLOCK_CHARS. The first row is used as the header, and every
 * row is written as "Header: value" pairs so values never lose their column.
 */
function tableSections(rows: TableRow[], prefix: string, page: number, withCells: boolean, sections: DocumentSection[]): void {
  const nonEmpty = rows.filter((r) => r.cells.some((c) => c.trim()));
  if (nonEmpty.length === 0) return;
  const [first, ...rest] = nonEmpty as [TableRow, ...TableRow[]];
  const header = rest.length > 0 ? first.cells.map((c, i) => c.trim() || `Column ${columnName(i)}`) : null;
  const body = header ? rest : nonEmpty;
  const width = Math.max(...nonEmpty.map((r) => r.cells.length));
  const headLine = header ? `Columns (row ${first.num}): ${header.join(' | ')}` : '';
  const line = (r: TableRow) =>
    `Row ${r.num}: ` +
    (header
      ? r.cells
          .map((v, i) => (v.trim() ? `${header[i] ?? `Column ${columnName(i)}`}: ${v.trim()}` : ''))
          .filter(Boolean)
          .join('; ')
      : r.cells.map((v) => v.trim()).join(' | '));
  let block: TableRow[] = [];
  let size = 0;
  const flush = () => {
    if (block.length === 0) return;
    const a = (block[0] as TableRow).num;
    const b = (block[block.length - 1] as TableRow).num;
    const range = a === b ? `row ${a}` : `rows ${a}–${b}`;
    const cells = withCells ? ` (A${a}:${columnName(width - 1)}${b})` : '';
    pushSection(sections, page, `${prefix}${range}${cells}`, [headLine, ...block.map(line)].filter(Boolean).join('\n'));
    block = [];
    size = 0;
  };
  for (const r of body) {
    const length = line(r).length + 1;
    if (block.length > 0 && size + length > TABLE_BLOCK_CHARS) flush();
    block.push(r);
    size += length;
  }
  flush();
}

/** RFC 4180 parsing (quoted fields, doubled quotes, line breaks inside quotes). */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function readCsv(text: string, delimiter: string | null): ExtractedDocument {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'));
  const delim = delimiter ?? [',', ';', '\t'].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0]!.d;
  const rows = parseDelimited(text, delim).map((cells, i) => ({ num: i + 1, cells }));
  const sections: DocumentSection[] = [];
  tableSections(rows, '', 1, false, sections);
  return { kind: 'csv', unitCount: rows.filter((r) => r.cells.some((c) => c.trim())).length, sections };
}

// ZIP packages (Word, PowerPoint, Excel) -----------------------------------------------------

interface ZipEntry {
  flags: number;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

interface Zip {
  has(name: string): boolean;
  names(): string[];
  text(name: string): Promise<string | null>;
}

function openZip(data: Uint8Array): Zip {
  const damaged = () => new DocumentReadError('This file is damaged and could not be opened.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw damaged();
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new DocumentReadError('This file is too large for Amber to open.');
  const entries = new Map<string, ZipEntry>();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== 0x02014b50) throw damaged();
    const nameLength = view.getUint16(p + 28, true);
    const name = utf8.decode(data.subarray(p + 46, p + 46 + nameLength));
    entries.set(name, {
      flags: view.getUint16(p + 8, true),
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      offset: view.getUint32(p + 42, true),
    });
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  let total = 0;
  return {
    has: (name) => entries.has(name),
    names: () => [...entries.keys()],
    async text(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      if (entry.flags & 1) throw new DocumentReadError(OLE_OFFICE);
      if (entry.size > MAX_ZIP_ENTRY_BYTES) throw new DocumentReadError('This file is too large for Amber to open.');
      const local = entry.offset;
      if (local + 30 > data.length || view.getUint32(local, true) !== 0x04034b50) throw damaged();
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = data.slice(start, start + entry.compressedSize);
      let bytes: Uint8Array;
      if (entry.method === 0) bytes = raw;
      else if (entry.method === 8) {
        // Stream the inflate and stop early, so a malicious "zip bomb" cannot exhaust memory.
        const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const parts: Uint8Array[] = [];
        let length = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.length;
            if (length > MAX_ZIP_ENTRY_BYTES || total + length > MAX_ZIP_TOTAL_BYTES) {
              await reader.cancel();
              throw new DocumentReadError('This file is too large for Amber to open.');
            }
            parts.push(value);
          }
        } catch (error) {
          if (error instanceof DocumentReadError) throw error;
          throw damaged();
        }
        bytes = new Uint8Array(length);
        let at = 0;
        for (const part of parts) {
          bytes.set(part, at);
          at += part.length;
        }
      } else throw damaged();
      total += bytes.length;
      return utf8.decode(bytes);
    },
  };
}

type ParseXml = (text: string) => Document;

/** Parses with the injected parser and turns parser errors into a readable message. */
function parseWith(parse: ParseXml, text: string): Document {
  let doc: Document;
  try {
    doc = parse(text);
  } catch {
    throw new DocumentReadError('This file is damaged and could not be read.');
  }
  if (doc.getElementsByTagName('parsererror').length > 0) throw new DocumentReadError('This file is damaged and could not be read.');
  return doc;
}

const all = (root: Document | Element, local: string): Element[] => Array.from(root.getElementsByTagNameNS('*', local));
const child = (el: Element, local: string): Element | undefined => kids(el).find((c) => c.localName === local);
const attr = (el: Element, local: string): string | null => Array.from(el.attributes).find((a) => a.localName === local && !a.namespaceURI)?.value ?? null;
/** The r:id attribute (relationship id), as opposed to a plain id attribute. */
const relId = (el: Element): string | null => Array.from(el.attributes).find((a) => a.localName === 'id' && a.namespaceURI?.endsWith('/relationships'))?.value ?? null;
const valAttr = (el: Element | undefined): string | null => (el ? (Array.from(el.attributes).find((a) => a.localName === 'val')?.value ?? null) : null);

/** Relationship id → package path, resolved against the folder of the part that owns them. */
async function readRels(zip: Zip, parseXml: ParseXml, relsPath: string, baseDir: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const xml = await zip.text(relsPath);
  if (!xml) return map;
  for (const rel of all(parseWith(parseXml, xml), 'Relationship')) {
    const id = attr(rel, 'Id');
    const target = attr(rel, 'Target');
    if (!id || !target || attr(rel, 'TargetMode') === 'External') continue;
    const parts = target.startsWith('/') ? target.slice(1).split('/') : [...baseDir.split('/').filter(Boolean), ...target.split('/')];
    const resolved: string[] = [];
    for (const part of parts) {
      if (part === '..') resolved.pop();
      else if (part !== '.') resolved.push(part);
    }
    map.set(id, resolved.join('/'));
  }
  return map;
}

/** Text of a DrawingML or WordprocessingML element, keeping tabs and line breaks. */
function runText(el: Element): string {
  let out = '';
  for (const node of kids(el)) {
    switch (node.localName) {
      case 't':
        out += node.textContent ?? '';
        break;
      case 'tab':
        out += '\t';
        break;
      case 'br':
      case 'cr':
        out += '\n';
        break;
      case 'delText':
      case 'instrText':
      case 'rPr':
      case 'pPr':
        break;
      default:
        out += runText(node);
    }
  }
  return out;
}

function tableText(tbl: Element): string {
  return all(tbl, 'tr')
    .filter((tr) => nearestTable(tr) === tbl) // rows of nested tables stay inside their cell's text
    .map((tr) =>
      kids(tr)
        .filter((c) => c.localName === 'tc')
        .map((tc) =>
          all(tc, 'p')
            .map((p) => runText(p).trim())
            .filter(Boolean)
            .join(' '),
        )
        .join(' | '),
    )
    .filter((row) => row.replace(/[|\s]/g, ''))
    .join('\n');
}

function nearestTable(el: Element): Element | null {
  for (let p = parentOf(el); p; p = parentOf(p)) if (p.localName === 'tbl') return p;
  return null;
}

async function readDocx(zip: Zip, parseXml: ParseXml, signal: AbortSignal): Promise<ExtractedDocument> {
  // Heading styles by id: their names are "heading 1"… or "Title" in every Word language.
  const headingStyles = new Set<string>();
  const stylesXml = await zip.text('word/styles.xml');
  if (stylesXml) {
    for (const style of all(parseWith(parseXml, stylesXml), 'style')) {
      const name = valAttr(child(style, 'name'))?.toLowerCase() ?? '';
      const id = Array.from(style.attributes).find((a) => a.localName === 'styleId')?.value;
      if (id && (/^heading \d$/.test(name) || name === 'title')) headingStyles.add(id);
    }
  }
  const doc = parseWith(parseXml, (await zip.text('word/document.xml')) as string);
  check(signal);
  const body = all(doc, 'body')[0];
  if (!body) throw new DocumentReadError('This file is damaged or is not a valid Word file.');

  const sections: DocumentSection[] = [];
  let heading: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    pushSection(sections, sections.length + 1, heading ? `section “${heading}”` : 'start of document', lines.join('\n'));
    lines = [];
  };
  const walk = (parent: Element) => {
    for (const el of kids(parent)) {
      if (el.localName === 'p') {
        const text = runText(el).replace(/[ \t]+/g, ' ').trim();
        const pPr = child(el, 'pPr');
        const style = valAttr(pPr && child(pPr, 'pStyle'));
        const isHeading = (style !== null && headingStyles.has(style)) || (pPr !== undefined && child(pPr, 'outlineLvl') !== undefined);
        if (isHeading && text) {
          flush();
          heading = text.slice(0, 70);
          lines.push(text);
        } else if (text) {
          lines.push(pPr && child(pPr, 'numPr') ? `• ${text}` : text);
        }
      } else if (el.localName === 'tbl') {
        const table = tableText(el);
        if (table) lines.push(table);
      } else if (el.localName !== 'sectPr') {
        walk(el); // content controls, inserted text, custom XML…
      }
    }
  };
  walk(body);
  flush();
  return { kind: 'docx', unitCount: sections.length, sections };
}

async function readPptx(zip: Zip, parseXml: ParseXml, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<ExtractedDocument> {
  const presentation = parseWith(parseXml, (await zip.text('ppt/presentation.xml')) as string);
  const rels = await readRels(zip, parseXml, 'ppt/_rels/presentation.xml.rels', 'ppt');
  let slides = all(presentation, 'sldId')
    .map((el) => rels.get(relId(el) ?? ''))
    .filter((path): path is string => Boolean(path && zip.has(path)));
  if (slides.length === 0) {
    slides = zip
      .names()
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));
  }
  const sections: DocumentSection[] = [];
  for (const [i, path] of slides.entries()) {
    check(signal);
    const slide = parseWith(parseXml, (await zip.text(path)) as string);
    const lines: string[] = [];
    const walk = (parent: Element) => {
      for (const el of kids(parent)) {
        if (el.localName === 'tbl') {
          const table = tableText(el);
          if (table) lines.push(table);
        } else if (el.localName === 'p') {
          const text = runText(el).replace(/[ \t]+/g, ' ').trim();
          if (text) lines.push(text);
        } else walk(el);
      }
    };
    walk(slide.documentElement);
    pushSection(sections, i + 1, `slide ${i + 1}`, lines.join('\n'));
    onProgress((i + 1) / slides.length);
  }
  if (sections.length === 0) throw new DocumentReadError('No readable text was found in this presentation (its slides may contain only pictures).');
  return { kind: 'pptx', unitCount: slides.length, sections };
}

async function readXlsx(zip: Zip, parseXml: ParseXml, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<ExtractedDocument> {
  const workbook = parseWith(parseXml, (await zip.text('xl/workbook.xml')) as string);
  const rels = await readRels(zip, parseXml, 'xl/_rels/workbook.xml.rels', 'xl');
  const shared: string[] = [];
  const sharedXml = await zip.text('xl/sharedStrings.xml');
  if (sharedXml) {
    for (const si of all(parseWith(parseXml, sharedXml), 'si')) {
      // Phonetic guides (rPh) repeat the text in another script; leave them out.
      shared.push(
        all(si, 't')
          .filter((t) => parentOf(t)?.localName !== 'rPh')
          .map((t) => t.textContent ?? '')
          .join(''),
      );
    }
  }
  const sheets = all(workbook, 'sheet').map((el) => ({ name: attr(el, 'name') ?? 'Sheet', path: rels.get(relId(el) ?? '') }));
  const sections: DocumentSection[] = [];
  let cellCount = 0;
  for (const [i, sheet] of sheets.entries()) {
    check(signal);
    const xml = sheet.path ? await zip.text(sheet.path) : null;
    if (!xml) continue;
    const rows: TableRow[] = [];
    for (const row of all(parseWith(parseXml, xml), 'row')) {
      const num = Number(attr(row, 'r')) || rows.length + 1;
      const cells: string[] = [];
      let next = 0;
      for (const c of kids(row).filter((e) => e.localName === 'c')) {
        const ref = attr(c, 'r');
        const letters = ref ? (/^[A-Z]+/.exec(ref)?.[0] ?? '') : '';
        const col = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : next;
        next = col + 1;
        const type = attr(c, 't');
        const v = child(c, 'v')?.textContent ?? '';
        let value: string;
        if (type === 's') value = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') value = all(c, 't').map((t) => t.textContent ?? '').join('');
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else value = v;
        if (col < 16_384) cells[col] = value;
        if (++cellCount > MAX_SHEET_CELLS) throw new DocumentReadError('This workbook is too large for Amber to index. Try a smaller file.');
      }
      rows.push({ num, cells: Array.from(cells, (v) => v ?? '') });
    }
    tableSections(rows, `sheet “${sheet.name.slice(0, 40)}”, `, i + 1, true, sections);
    onProgress((i + 1) / sheets.length);
  }
  if (sections.length === 0) throw new DocumentReadError('No readable data was found in this workbook.');
  return { kind: 'xlsx', unitCount: sheets.length, sections };
}
