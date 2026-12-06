// Limits and helpers for documents attached to a chat. Files are read on this PC; only the
// extracted text (with its source locations) is stored.

export type DocumentKind = 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'csv' | 'text' | 'markdown' | 'rtf';
export const DOCUMENT_KINDS: readonly DocumentKind[] = ['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'text', 'markdown', 'rtf'];

/** Shown in the attach button tooltip and in "unsupported file" messages. */
export const SUPPORTED_FORMATS = 'PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, text, Markdown, RTF and code files';
/** File-picker filter: every extension Amber can read. */
export const ACCEPTED_EXTENSIONS = '.pdf,.docx,.pptx,.xlsx,.csv,.tsv,.txt,.text,.md,.markdown,.rtf,.json,.jsonl,.log,.ini,.cfg,.conf,.yaml,.yml,.toml,.xml,.html,.htm,.css,.scss,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.java,.kt,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.swift,.lua,.r,.sql,.sh,.ps1,.bat,.cmd,.vue,.svelte';
/** Code and config files are read as plain text. */
export const CODE_EXTENSIONS = new Set('.json .jsonl .log .ini .cfg .conf .yaml .yml .toml .xml .html .htm .css .scss .js .mjs .cjs .ts .tsx .jsx .py .java .kt .c .h .cpp .hpp .cs .go .rs .rb .php .swift .lua .r .sql .sh .ps1 .bat .cmd .vue .svelte'.split(' ').map((e) => e.slice(1)));

export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
export const MAX_PDF_PAGES = 2000;
export const MAX_DOCUMENT_SECTIONS = 20_000;
export const MAX_DOCUMENT_TEXT_CHARS = 8_000_000;
export const MAX_SECTION_TEXT_CHARS = 400_000;
export const MAX_LOCATION_CHARS = 120;
/** Below this many extracted characters on every page, a PDF is treated as scanned (image-only). */
export const MIN_CHARS_PER_PAGE = 20;

const KIND_LABEL: Record<DocumentKind, string> = {
  pdf: 'PDF',
  docx: 'Word',
  pptx: 'PowerPoint',
  xlsx: 'Excel',
  csv: 'CSV',
  text: 'Text',
  markdown: 'Markdown',
  rtf: 'RTF',
};

const UNIT: Record<DocumentKind, [string, string]> = {
  pdf: ['page', 'pages'],
  docx: ['section', 'sections'],
  pptx: ['slide', 'slides'],
  xlsx: ['sheet', 'sheets'],
  csv: ['row', 'rows'],
  text: ['line', 'lines'],
  markdown: ['line', 'lines'],
  rtf: ['line', 'lines'],
};

/** "PDF, 2 pages", "Excel, 3 sheets" … */
export function describeDocument(kind: DocumentKind, unitCount: number): string {
  const [one, many] = UNIT[kind];
  return `${KIND_LABEL[kind]}, ${unitCount.toLocaleString()} ${unitCount === 1 ? one : many}`;
}

export function isDocumentKind(value: unknown): value is DocumentKind {
  return typeof value === 'string' && (DOCUMENT_KINDS as readonly string[]).includes(value);
}

/** Keeps only a safe display name: no folders, no control characters. */
export function sanitizeDocumentName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const base = input.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return cleaned || null;
}

/** A source location such as "p. 4", "slide 2" or "sheet “Sales”, rows 2–40". */
export function sanitizeLocation(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LOCATION_CHARS);
  return cleaned || null;
}
