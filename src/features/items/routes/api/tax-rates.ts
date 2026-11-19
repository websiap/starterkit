import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Every tax rate, highest first. */
export const GET: Handler<Env> = async (c) => c.json({ items: await database(c.env).itemsTaxRates() })
