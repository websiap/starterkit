import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Kelola Stok: one row per stock rule of a product that tracks stock. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListInventory(new URL(c.req.url).search))
