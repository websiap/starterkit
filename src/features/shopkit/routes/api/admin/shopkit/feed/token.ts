import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Buat alamat baru: the old one stops at once. */
export const POST: Handler<Env> = async (c) => c.json(await database(c.env).shopkitRenewFeed(c.get('user').id))
