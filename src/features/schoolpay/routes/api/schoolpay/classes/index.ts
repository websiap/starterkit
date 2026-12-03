import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId, yearQuery } from '@/features/schoolpay/http'

const badYear = { error: 'Tahun ajaran tidak valid.' }

/** `?tahun=`: the classes of that year, the active year's when absent. */
export const GET: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json(badYear, 400)
  return reply(c, await database(c.env).schoolpayClassList(userId(c), year))
}

/** `?tahun=` and `{ name, grade }`. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json(badYear, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayClassCreate(userId(c), year, input), 201)
}
