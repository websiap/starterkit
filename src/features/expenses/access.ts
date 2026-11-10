import { sessionHash } from '@/features/auth/server'
import { activeSession, notify } from './realtime'
import { canonicalCreatePayload, type DomainResult } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** Hash before entering the transaction; authorization and mutation cannot interleave. */
export async function authorized<T>(ctx: DurableObjectState, storage: Storage, token: string | null,
  write: boolean, operation: (userId: number) => DomainResult<T>): Promise<DomainResult<T>> {
  const hash = await sessionHash(token)
  const result = storage.transactionSync((): DomainResult<T> => {
    const userId = activeSession(storage.sql, hash)
    if (!userId) return { ok: false, status: 401, error: 'Silakan login kembali.', code: 'unauthorized' }
    return operation(userId)
  })
  if (write && result.ok) notify(ctx, storage.sql)
  return result
}

export async function prepareReceiptDigest(input: unknown): Promise<string> {
  const payload = canonicalCreatePayload(input)
  if (payload === null) return ''
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
