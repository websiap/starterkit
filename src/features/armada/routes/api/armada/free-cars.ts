import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** `?start=2027-03-10T09:00&end=2027-03-10T12:00`, in the office's zone. */
export const GET: Handler<Env> = async (c) =>
  respond(c, await database(c.env).armadaFreeCars({ start: c.req.query('start') ?? '', end: c.req.query('end') ?? '' }))
