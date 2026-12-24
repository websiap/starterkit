import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json(await database(c.env).urunjawabCounts(c.get('user').id))
