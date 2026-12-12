import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// What screens get of the mosque information, for the live preview on the admin pages.
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaScreenInfo())
