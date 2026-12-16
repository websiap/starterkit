import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { orderAnswer, originOf } from '@/features/kios/http'
import { readCheckout } from '@/features/kios/order'

// Public: the checkout's "Beli Sekarang" (SPEC 8). The Durable Object checks everything again in one write; orders are
// limited per client and per email.
export const access = 'public'

/** `{ code, quantity, amount?, email, name, phone, answers, method, consent }` → `{ number, secret }`. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const code = typeof input?.code === 'string' && /^[a-z0-9]{12}$/.test(input.code) ? input.code : null
  if (!code) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  const result = await database(c.env).kiosCreateOrder(code, readCheckout(input), clientKey(c), originOf(c))
  if (!result) return c.json({ error: 'Produk tidak ditemukan.' }, 404)
  return orderAnswer(c, result, 201)
}
