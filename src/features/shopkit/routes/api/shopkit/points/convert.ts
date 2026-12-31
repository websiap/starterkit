import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, notFound } from '@/features/shopkit/http'
import { parseConvertPointsPayload } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

export const access = 'public'

/** Manual conversion of loyalty points into customer balance (own session only, idempotent, rate-limited 10/15m). */
export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Halaman')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  const parsed = parseConvertPointsPayload(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitConvertPoints(hash, parsed.value, clientKey(c))
  if ('ok' in result) return c.json(result, 200)
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
