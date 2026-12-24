import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Every booking, one tab at a time (`?tab=approved`), with search and filters. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).armadaListAllBookings(c.get('user').id, new URL(c.req.url).search))
