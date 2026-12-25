import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Rows an admin had added and then deleted. Filters: from, to, employee. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListDeletions(new URL(c.req.url).search))
