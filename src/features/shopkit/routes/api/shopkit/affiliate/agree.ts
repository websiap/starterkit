import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Customer-session endpoint (own session only; staff Login Sebagai Pelanggan refused with 403).
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Masuk ke akunmu dulu.' }, 401)
  const body = await jsonInput(c) as { version?: unknown } | null
  if (!body || typeof body.version !== 'number' || !Number.isInteger(body.version) || body.version < 1) return invalidRequest(c)
  const db = database(c.env)
  const result = await db.shopkitAgreeAffiliateTerms(hash, body.version)
  if (!('ok' in result)) return c.json({ error: result.error }, result.status)
  // Q2: return refreshed view so products/coupons appear immediately after agreeing without reloading.
  const view = await db.shopkitStoreAffiliateView(hash, new URL(c.req.url).origin)
  return c.json({ ...result, ...(view ? { view } : {}) })
}
