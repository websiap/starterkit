import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Daftar Order: tabs, search, filters, and a date range (order-admin.ts). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListOrders(new URL(c.req.url).search))
