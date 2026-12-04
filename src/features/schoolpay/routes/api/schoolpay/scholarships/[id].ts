import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, idParam, reply, userId } from '@/features/schoolpay/http'

/** One scholarship, as a row of the list. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayScholarshipGet(userId(c), id))
}

/** Same body as POST; retariffs the months it leaves and enters. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayScholarshipUpdate(userId(c), id, input))
}

/** Removes it; its months go back to the base tariff. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayScholarshipDelete(userId(c), id))
}
