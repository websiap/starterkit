import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCourier } from '@/features/shopkit/shipping'
import { database } from '@/server/db'

/** Pengaturan > Pengiriman, Kurir. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListCouriers())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseCourier(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveCourier(parsed.value))!
  return 'errors' in result ? c.json(result, 422) : c.json(result.courier, 201)
}
