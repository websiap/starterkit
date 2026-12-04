import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=`: invoices of every active type of that year for every student of a class there who has none. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (!year) return c.json({ error: 'Pilih tahun ajaran.' }, 400)
  return reply(c, await database(c.env).schoolpayInvoiceGenerateYear(userId(c), year), 201)
}
