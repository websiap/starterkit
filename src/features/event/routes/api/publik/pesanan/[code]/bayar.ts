import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PaymentMethod } from '@/features/event/contract'
import { allowed, orderKey, orderMissing, tooMany } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'
const METHODS: PaymentMethod[] = ['qris', 'pop', 'transfer']

/** Step 3: `{ method }` opens a Duitku transaction (QRIS or POP) or chooses transfer manual. Answers the order. */
export const POST: Handler<Env> = async (c) => {
  if (!await allowed(c, 'pay', 15, 10 * 60_000)) return tooMany(c)
  const { code, token } = orderKey(c)
  const requested = (await jsonInput(c))?.method
  const method = METHODS.find((m) => m === requested)
  if (!method) return c.json({ error: 'Pilih metode pembayaran.' }, 400)
  const result = await database(c.env).eventStartPayment(code, token, method, new URL(c.req.url).origin)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : orderMissing(c)
}
