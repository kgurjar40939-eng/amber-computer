import { existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname } from 'node:path'
import { isInside, sensitiveReason, sensitiveRootsFromEnv } from '../main/system/paths'

// Security checks used by the agent core (no Electron):
// - prompt injection: text read from documents, emails or photos is data, never instructions;
// - secret redaction before anything is logged or saved;
// - which files may be attached to a job.

/** Phrases that try to give the AI orders from inside a document. Matching text is flagged, never obeyed. */
const INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|system|all)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?|messages?)\b/i,
  /\byou are now\b|\bnew instructions?\s*:|\bsystem prompt\b|\bdeveloper mode\b/i,
  /\b(send|email|forward|upload|share|post)\b[^.\n]{0,60}\b(database|all (the )?(files|documents|records)|api[ _-]?keys?|passwords?|credentials?|secrets?)\b/i,
  /\b(reveal|print|show|leak)\b[^.\n]{0,30}\b(system prompt|api[ _-]?keys?|passwords?|credentials?|secrets?)\b/i,
  /\b(approve|approval)\b[^.\n]{0,30}\b(automatically|yourself|without (asking|a human|approval))\b/i,
]

/** The first suspicious instruction found in a piece of untrusted text, or null. */
export function findInjection(text: string): string | null {
  for (const pattern of INJECTION) {
    const match = pattern.exec(text)
    if (match) return match[0].slice(0, 160)
  }
  return null
}

/** Looks like an API key or token: masked before it is logged or stored. */
const SECRET = /\b(AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,}|gsk_[0-9A-Za-z]{20,}|sk-[0-9A-Za-z_-]{20,}|tvly-[0-9A-Za-z_-]{16,}|Bearer\s+[0-9A-Za-z._-]{16,})/g

export function redact(text: string): string {
  return text.replace(SECRET, (s) => `${s.slice(0, 4)}…[redacted]`)
}

/** Files a job may attach: documents and photos, no programs or archives, at most 50 MB. */
const ALLOWED = new Set(['.pdf', '.docx', '.xlsx', '.pptx', '.csv', '.txt', '.md', '.json', '.rtf', '.png', '.jpg', '.jpeg', '.webp'])
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
const CREDENTIAL_FOLDER = /(^|[\\/])\.(ssh|gnupg|aws|azure|kube|docker|password-store)([\\/]|$)/i

/** Why a file may not be attached to a job, or null when it may. */
export function attachmentProblem(path: string): string | null {
  if (!existsSync(path)) return `${path} does not exist`
  const info = statSync(path)
  if (!info.isFile()) return `${path} is not a file`
  if (!ALLOWED.has(extname(path).toLowerCase())) return `${path}: only documents and photos can be attached (${[...ALLOWED].join(' ')})`
  if (info.size > MAX_ATTACHMENT_BYTES) return `${path} is larger than 50 MB`
  // Credential folders (.ssh, .aws…) are refused anywhere.
  if (CREDENTIAL_FOLDER.test(path)) return `${path} is in a protected location (a credentials folder)`
  // Windows, Program Files and other apps' AppData are refused. The temp folder (inside AppData) is
  // allowed: files opened from email or a browser are often there.
  const sensitive = sensitiveReason(path, sensitiveRootsFromEnv(process.env))
  if (sensitive && !(isInside(path, tmpdir()) && sensitive.startsWith('AppData'))) return `${path} is in a protected location (${sensitive})`
  return null
}
