import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { buyerHash } from '@/features/kios/http'
import { forgetStorefront } from '@/features/kios/public-cache'
import { readReview } from '@/features/kios/review'

// Public: the buyer's Area Pembeli session decides, not a staff account (TC-37).
export const access = 'public'

const missing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)

/** "Beri Ulasan" and "Ubah Ulasan": `{ rating, body, name, hideName }`. */
export const PUT: Handler<Env> = async (c) => {
  const input = readReview(await jsonInput(c))
  const hash = await buyerHash(c)
  if (!hash) return missing(c)
  if (!input.ok) return c.json({ error: input.error }, 422)
  const result = await database(c.env).kiosSaveReview(hash, c.req.param('code') ?? '', input.value, clientKey(c))
  if (!result) return missing(c)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  forgetStorefront()
  return c.json(result)
}

/** "Hapus ulasan". */
export const DELETE: Handler<Env> = async (c) => {
  const result = await database(c.env).kiosDeleteReview(await buyerHash(c), c.req.param('code') ?? '')
  if (!result) return missing(c)
  forgetStorefront()
  return c.json(result)
}
