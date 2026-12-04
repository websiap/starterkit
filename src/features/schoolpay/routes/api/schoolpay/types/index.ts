import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=`: the year's payment types, the active year's when absent. */
export const GET: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  return reply(c, await database(c.env).schoolpayTypeList(userId(c), year))
}

/** `?tahun=` and `{ name, kind, amount, sort, active, grades }`. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayTypeCreate(userId(c), year, input), 201)
}
