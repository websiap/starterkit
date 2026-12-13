import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Riwayat Email: `q` (recipient, subject), `status` (pending, sent, failed), paging. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListEmailLog(new URL(c.req.url).search))
