import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=` and `{ typeIds, tariffs? }`: copies the chosen types of the previous year into that year, with new tariffs for those in `tariffs`. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayTypeCopy(userId(c), year, input.typeIds, input.tariffs))
}
