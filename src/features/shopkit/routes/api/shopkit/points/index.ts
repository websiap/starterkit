import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { parseRedeemPayload } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

export const access = 'public'

const noStore = (c: { header: (name: string, value: string) => void }) => c.header('Cache-Control', 'private, no-store')

/** Customer's own loyalty points summary, rewards, requests (20/page), and history (20/page). */
export const GET: Handler<Env> = async (c) => {
  noStore(c)
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Halaman')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  const rawPage = Number(c.req.query('page') ?? '1')
  const rawReqPage = Number(c.req.query('rpage') ?? '1')
  const data = await db.shopkitStoreRewards(hash, {
    page: Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1,
    reqPage: Number.isInteger(rawReqPage) && rawReqPage >= 1 ? rawReqPage : 1,
  })
  return data ? c.json(data) : c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
}

/** Redeem one reward (same-origin JSON write, idempotent via `idempotencyKey`, rate-limited 10/15m). */
export const POST: Handler<Env> = async (c) => {
  noStore(c)
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Halaman')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  const parsed = parseRedeemPayload(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitRedeemReward(hash, parsed.value, clientKey(c), new URL(c.req.url).origin)
  if (!result) return notFound(c, 'Data')
  if ('ok' in result) {
    mailDeliverSoon(c)
    return c.json(result, 201)
  }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
