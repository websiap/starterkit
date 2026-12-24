import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { badId, idParam, respond } from '@/features/armada/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? badId(c) : respond(c, await database(c.env).armadaGetBooking(c.get('user').id, id))
}
