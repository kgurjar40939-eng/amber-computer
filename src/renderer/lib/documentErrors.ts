import type { DocumentKind } from '../../shared/documents';
export type { ExtractedDocument } from '../../shared/types';
// The error classes live with the shared reader; re-exported here for the Chat screen.
export { DocumentCancelledError, DocumentReadError } from '../../shared/documentReader';

export type { DocumentKind };
