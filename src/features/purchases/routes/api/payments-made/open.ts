import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?contact=<vendor id>&payment=<id>`: what a payment to the vendor can be allocated to (`payment`: the one being edited). */
export const GET: Handler<Env> = async (c) => {
  const contact = Number(c.req.query('contact'))
  const payment = Number(c.req.query('payment') ?? 0)
  if (!Number.isSafeInteger(contact) || contact < 1 || !Number.isSafeInteger(payment) || payment < 0) return c.json({ error: 'Pemasok tidak valid.' }, 400)
  return c.json(await database(c.env).purchasesOpenBills(contact, payment))
}
