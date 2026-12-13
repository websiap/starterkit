import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Home's figures: sales today and this week, orders needing action. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitHomeFigures())
