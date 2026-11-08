import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).listAllLeave(new URL(c.req.url).search))
