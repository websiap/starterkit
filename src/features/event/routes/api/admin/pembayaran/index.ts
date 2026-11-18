import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Whether Duitku and the default transfer instructions are set (never the key). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).eventDuitkuStatus())
