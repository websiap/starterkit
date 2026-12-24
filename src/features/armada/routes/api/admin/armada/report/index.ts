import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** `?month=2027-03` */
export const GET: Handler<Env> = async (c) => respond(c, await database(c.env).armadaReport(c.get('user').id, c.req.query('month') ?? ''))
