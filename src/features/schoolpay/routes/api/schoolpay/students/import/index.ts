import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId, yearQuery } from '@/features/schoolpay/http'

/** Saves every pasted row or none; `?tahun=` picks the year whose classes the rows name (the active year by default). */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayStudentImport(userId(c), input.records, year), 201)
}
