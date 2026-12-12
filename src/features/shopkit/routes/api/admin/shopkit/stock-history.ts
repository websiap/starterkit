import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Riwayat Stok, newest first. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListStockHistory(new URL(c.req.url).search))
