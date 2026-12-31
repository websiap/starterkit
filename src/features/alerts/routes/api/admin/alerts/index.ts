import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Whether alerts can go out, and the latest entries of the log. */
export const GET: Handler<Env> = async c => c.json(await database(c.env).alertsOverview())
