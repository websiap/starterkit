import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, search, userId } from '@/features/schoolpay/http'

/** The type's invoices: q, sort, page, size, kelas. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayTypeInvoices(userId(c), id, search(c)))
}
