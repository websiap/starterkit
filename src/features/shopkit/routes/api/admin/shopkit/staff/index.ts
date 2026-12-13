import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Hak Akses: every staff account and what it may do. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitStaff(c.get('user').id))
