import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, search, userId } from '@/features/schoolpay/http'

/** q, sort, page, size, status, from, to, metode, kasir, siswa. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayPaymentList(userId(c), search(c)))

/** `{ studentId, methodId, date?, note?, lines: [{ lineId, amount }] }` → the receipt. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayPay(userId(c), input), 201)
}
