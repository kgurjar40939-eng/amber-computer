import type { CloudProviderId, ProviderInfo } from '@shared/types'
import { getDb } from '../storage/db'
import type { ProviderError } from './types'

export type ProviderFlag = ProviderInfo['state']

const OK: ProviderFlag = { flag: 'ok', detail: null, resetAt: null }

/** Quota and payment flags persist, so Amber never retries blindly after a restart. */
export function readProviderState(id: CloudProviderId): ProviderFlag {
  const row = getDb().prepare('SELECT flag, detail, reset_at FROM provider_state WHERE provider = ?').get(id) as
    | { flag: ProviderFlag['flag']; detail: string | null; reset_at: number | null }
    | undefined
  if (!row) return OK
  // A flag with a reset time clears itself once that time has passed.
  if (row.reset_at !== null && row.reset_at <= Date.now()) {
    clearProviderState(id)
    return OK
  }
  return { flag: row.flag, detail: row.detail, resetAt: row.reset_at }
}

export function clearProviderState(id: CloudProviderId): void {
  getDb().prepare('DELETE FROM provider_state WHERE provider = ?').run(id)
}

/** Next midnight UTC: when daily free quotas usually reset. */
const nextUtcMidnight = (): number => {
  const d = new Date()
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

export function flagFromError(id: CloudProviderId, error: ProviderError): ProviderFlag | null {
  let flag: ProviderFlag
  switch (error.kind) {
    case 'quota':
      flag = { flag: 'exhausted', detail: error.message, resetAt: error.resetAt ?? nextUtcMidnight() }
      break
    case 'paid':
      flag = { flag: 'paid-required', detail: error.message, resetAt: null }
      break
    case 'auth':
      flag = { flag: 'error', detail: error.message, resetAt: null }
      break
    case 'network':
      // Short back-off, then hybrid mode tries the cloud again.
      flag = { flag: 'error', detail: error.message, resetAt: Date.now() + 5 * 60_000 }
      break
    default:
      return null
  }
  getDb()
    .prepare(
      `INSERT INTO provider_state (provider, flag, detail, reset_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET flag = excluded.flag, detail = excluded.detail,
         reset_at = excluded.reset_at, updated_at = excluded.updated_at`,
    )
    .run(id, flag.flag, flag.detail, flag.resetAt, Date.now())
  return flag
}
