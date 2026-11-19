import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The customers: `?q=&status=&sort=&page=&size=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).contactsList(new URL(c.req.url).search, 'customer'))
