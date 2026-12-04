import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=` and `{ classes: [{ name, grade }] }`: creates them all, or none when one row is refused. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayClassCreateMany(userId(c), year, input), 201)
}
