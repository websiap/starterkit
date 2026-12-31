import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash, invalidRequest, notFound } from '@/features/shopkit/http'
import { REDEMPTION_CODE } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

export const access = 'public'

/** Cancel the customer's own waiting redemption request (another customer's code answers 404). */
export const DELETE: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Halaman')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  const code = c.req.param('code') ?? ''
  if (!REDEMPTION_CODE.test(code)) return notFound(c, 'Penukaran')
  const rawSeen = c.req.query('seenVoidedPoints')
  let seenVoidedPoints: number | undefined
  if (rawSeen !== undefined) {
    if (!/^\d+$/.test(rawSeen)) return invalidRequest(c)
    seenVoidedPoints = Number(rawSeen)
  }
  const result = await db.shopkitCancelRedemption(hash, code, seenVoidedPoints)
  if (!result) return notFound(c, 'Penukaran')
  if ('ok' in result) return c.json(result)
  return c.json({ error: result.error, ...(result.voidedPoints !== undefined ? { voidedPoints: result.voidedPoints } : {}) }, result.status)
}
