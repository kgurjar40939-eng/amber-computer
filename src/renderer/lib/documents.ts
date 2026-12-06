import { DocumentReadError, extractFromBytes, type XmlDocument } from '../../shared/documentReader';
import type { ExtractedDocument } from './documentErrors';

// The Chat screen's document reader: the shared reader (src/shared/documentReader.ts) with the
// browser's DOMParser for Office files and the main process (pdf.js) for PDFs.

const parseXml = (text: string): XmlDocument => new DOMParser().parseFromString(text, 'application/xml') as unknown as XmlDocument;

export async function extractDocument(file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<ExtractedDocument> {
  const data = new Uint8Array(await file.arrayBuffer());
  return extractFromBytes(file.name, data, {
    parseXml,
    readPdf: async () => {
      // PDFs are read by Amber's main process (pdf.js), which needs the file's location on disk.
      const path = window.amber.files.pathOf(file);
      if (!path) throw new DocumentReadError('This PDF could not be opened from here. Save it to a folder first, then attach it.');
      return window.amber.documents.extractPdf(path);
    },
    looksLikeText: file.type.startsWith('text/'),
    onProgress,
    signal,
  });
}
