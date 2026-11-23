import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Every tunnel of every account, from the snapshot. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cftunnelList())
