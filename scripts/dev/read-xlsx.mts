import { readFileSync } from 'node:fs'
import { extractFromBytes } from '../../src/shared/documentReader'
import { DOMParser } from '@xmldom/xmldom'
const parseXml = (t: string) => new DOMParser().parseFromString(t, 'application/xml') as never
const data = new Uint8Array(readFileSync('docs/dataset/Project-Alpha-sample-data.xlsx'))
const doc = await extractFromBytes('x.xlsx', data, { parseXml, readPdf: async () => { throw new Error('no pdf') } })
console.log(doc.kind, 'sheets/parts:', doc.sections.length)
for (const s of doc.sections.slice(0, 12)) console.log('-', s.location, '|', s.text.replace(/\s+/g, ' ').slice(0, 110))
