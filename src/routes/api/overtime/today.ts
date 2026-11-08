import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).todayOvertime(c.get('user').id))
