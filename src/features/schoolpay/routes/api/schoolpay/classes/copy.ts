import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=`: copies the previous year's classes into that year, names and grades unchanged. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  return reply(c, await database(c.env).schoolpayClassCopy(userId(c), year))
}
