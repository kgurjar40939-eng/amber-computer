import type { ToolContext } from '../context'
import { documentText, readDocument } from '../documents'
import { askJson, containsQuote } from '../text'
import type { Conflict, Source, SpecialistResult } from '../types'

// spec_check: AI. Compares a submittal or vendor email with a spec section, clause by clause:
// complies, deviates or missing, with quotes and locations on both sides. Code then checks every
// quote really appears in its file; a verdict whose quote is not found becomes "unverified". When
// two documents give opposite verdicts on one clause, that is recorded as a conflict.

type Verdict = 'complies' | 'deviates' | 'missing' | 'unverified'

interface ClauseResult {
  clause: string
  requirement_quote: string
  requirement_location: string
  verdict: Verdict
  document_quote: string
  document_location: string
  note: string
  quotes_verified: boolean
}

const SYSTEM = `You check a construction document (a vendor submittal or a vendor message) against one specification section.
Work clause by clause. Copy every quote word for word from the texts given; never paraphrase a quote.
Never invent clauses, values, products or model numbers. If the document does not address a clause, the verdict is "missing".
Reply with JSON only.`

async function asText(ctx: ToolContext, path: string): Promise<string> {
  const doc = await readDocument(ctx.project, path)
  return doc.sections.map((s) => `[location: ${s.location}]\n${s.text}`).join('\n\n')
}

async function checkOne(ctx: ToolContext, spec: string, specText: string, document: string, clauses: string[]) {
  const docText = await asText(ctx, document)
  const only = clauses.length ? `Check only these clauses: ${clauses.join(', ')}.` : 'Include every requirement clause a product submittal should answer (ratings, construction, materials, protection, controls, testing, performance). Skip administrative clauses such as submittal lists, installation and site work.'
  const answer = await askJson(ctx.model, [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `SPECIFICATION (file: ${spec})\n${specText}\n\nDOCUMENT TO CHECK (file: ${document})\n${docText}\n\n${only}\nReturn JSON: {"clauses":[{"clause":"2.1.C","requirement_quote":"exact words from the specification","requirement_location":"the [location] it is in","verdict":"complies | deviates | missing","document_quote":"exact words from the document, empty when missing","document_location":"the [location] it is in, empty when missing","note":"one short sentence"}]}`,
    },
  ])
  const raw = (answer.value as { clauses?: Partial<ClauseResult>[] }).clauses ?? []
  const specFull = await documentText(ctx.project, spec)
  const docFull = await documentText(ctx.project, document)
  const results: ClauseResult[] = raw.map((c) => {
    const verdict = (['complies', 'deviates', 'missing'].includes(c.verdict ?? '') ? c.verdict : 'unverified') as Verdict
    const requirementOk = containsQuote(specFull, c.requirement_quote ?? '')
    const documentOk = verdict === 'missing' || containsQuote(docFull, c.document_quote ?? '')
    const verified = requirementOk && documentOk
    return {
      clause: String(c.clause ?? '?'),
      requirement_quote: c.requirement_quote ?? '',
      requirement_location: c.requirement_location ?? '',
      // A verdict resting on a quote that is not in the file cannot be trusted.
      verdict: verified ? verdict : 'unverified',
      document_quote: c.document_quote ?? '',
      document_location: c.document_location ?? '',
      note: verified ? (c.note ?? '') : `${c.note ?? ''} (quote not found in the ${requirementOk ? 'document' : 'specification'}; marked unverified)`.trim(),
      quotes_verified: verified,
    }
  })
  return { document, clauses: results, usage: answer.usage }
}

const ANY_TAG = /\b[A-Z]{2,5}-\d{2}\b/g

/**
 * Later messages about the same item tag (without attachments, so not the cover email of a
 * submittal). A vendor's follow-up email can change or contradict its submittal, so it is checked too.
 */
async function relatedMessages(ctx: ToolContext, spec: string, documents: string[]): Promise<string[]> {
  const texts = await Promise.all(documents.map((d) => documentText(ctx.project, d)))
  const tags = new Set(texts.join('\n').match(ANY_TAG) ?? [])
  if (tags.size === 0) return []
  return ctx.project
    .messages('inbox')
    .filter((m) => m.file !== spec && !documents.includes(m.file) && m.attachments.length === 0)
    .filter((m) => [...tags].some((t) => `${m.subject}\n${m.body}`.includes(t)))
    .map((m) => m.file)
}

export async function specCheck(input: Record<string, unknown>, ctx: ToolContext): Promise<SpecialistResult> {
  const spec = typeof input.spec === 'string' ? input.spec : ''
  const given = Array.isArray(input.documents) ? input.documents.filter((d): d is string => typeof d === 'string') : typeof input.document === 'string' ? [input.document] : []
  const clauses = Array.isArray(input.clauses) ? input.clauses.filter((c): c is string => typeof c === 'string') : []
  if (!spec || given.length === 0) throw new Error('spec_check needs "spec" (a spec file) and "documents" (submittal or email files)')
  const added = await relatedMessages(ctx, spec, given)
  const documents = [...given, ...added]
  const specText = await asText(ctx, spec)

  const perDocument = []
  const usage = { calls: 0, inputTokens: 0, outputTokens: 0, seconds: 0, model: '' }
  for (const document of documents) {
    const result = await checkOne(ctx, spec, specText, document, clauses)
    perDocument.push({ document: result.document, clauses: result.clauses })
    usage.calls += result.usage.calls
    usage.inputTokens += result.usage.inputTokens
    usage.outputTokens += result.usage.outputTokens
    usage.seconds += result.usage.seconds
    usage.model = result.usage.model
  }

  // Sources: every verified quote, on both sides.
  const sources: Source[] = []
  for (const d of perDocument) {
    for (const c of d.clauses.filter((x) => x.quotes_verified)) {
      sources.push({ file: spec, location: c.requirement_location, quote: c.requirement_quote })
      if (c.verdict !== 'missing') sources.push({ file: d.document, location: c.document_location, quote: c.document_quote })
    }
  }

  // Two documents that disagree on the same clause are a conflict for a human, not a finding.
  const conflicts: Conflict[] = []
  const byClause = new Map<string, { document: string; verdict: Verdict; quote: string; location: string }[]>()
  for (const d of perDocument) for (const c of d.clauses) byClause.set(c.clause, [...(byClause.get(c.clause) ?? []), { document: d.document, verdict: c.verdict, quote: c.document_quote, location: c.document_location }])
  for (const [clause, verdicts] of byClause) {
    const complies = verdicts.find((v) => v.verdict === 'complies')
    const deviates = verdicts.find((v) => v.verdict === 'deviates')
    if (complies && deviates) {
      conflicts.push({
        about: `clause ${clause} of ${spec}`,
        between: [complies.document, deviates.document],
        detail: `${complies.document} says it complies ("${complies.quote}"), but ${deviates.document} says otherwise ("${deviates.quote}").`,
        sources: [
          { file: complies.document, location: complies.location, quote: complies.quote },
          { file: deviates.document, location: deviates.location, quote: deviates.quote },
        ],
      })
    }
  }

  const all = perDocument.flatMap((d) => d.clauses)
  const verified = all.filter((c) => c.quotes_verified).length
  const confidence = all.length ? Math.round(0.9 * (verified / all.length) * 100) / 100 : 0
  return {
    output: {
      spec,
      ...(added.length ? { also_checked: added, why_also_checked: 'Later messages about the same item, which may change or contradict the document.' } : {}),
      documents: perDocument,
      totals: {
        complies: all.filter((c) => c.verdict === 'complies').length,
        deviates: all.filter((c) => c.verdict === 'deviates').length,
        missing: all.filter((c) => c.verdict === 'missing').length,
        unverified: all.filter((c) => c.verdict === 'unverified').length,
      },
    },
    sources,
    confidence,
    conflicts,
    usage,
    checked_how: `AI (${usage.model}) compared the clauses${added.length ? `, including ${added.length} later message(s) about the same item that code added (${added.join(', ')})` : ''}; code then checked every quote against the extracted text of its file: ${verified} of ${all.length} clause results verified, the rest marked unverified.${conflicts.length ? ` ${conflicts.length} clause(s) where documents disagree recorded as conflicts.` : ''}`,
  }
}
