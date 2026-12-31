import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { parseAffiliateJoin } from '@/features/shopkit/affiliate-contract'
import { customerHash, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { renderPage } from '@/features/shopkit/markdown'
import { database } from '@/server/db'

// Customer-session endpoint (own session only; staff Login Sebagai Pelanggan refused with 403).
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Masuk ke akunmu dulu.' }, 401)
  const parsed = parseAffiliateJoin(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitJoinAffiliate(hash, parsed.value, clientKey(c), new URL(c.req.url).origin)
  if ('ok' in result) {
    if (result.status === 'waiting') mailDeliverSoon(c)
    return c.json(result)
  }
  if ('errors' in result) return c.json(result, 422)
  if ('latestTerms' in result) {
    return c.json({ error: result.error, latestTerms: result.latestTerms, latestHtml: renderPage(result.latestTerms.body) }, result.status)
  }
  return c.json({ error: result.error }, result.status)
}
