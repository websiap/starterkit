import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Cek ongkir: the choices a buyer in `district` would see for `grams`. */
export const GET: Handler<Env> = async (c) => {
  const district = c.req.query('district') ?? ''
  const grams = Number(c.req.query('grams'))
  if (!/^\d{2}\.\d{2}\.\d{2}$/.test(district) || !Number.isInteger(grams) || grams < 0 || grams > 100_000_000) return invalidRequest(c)
  return c.json(await database(c.env).shopkitQuoteShipping(district, grams))
}
