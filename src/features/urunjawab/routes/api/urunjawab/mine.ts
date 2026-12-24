import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json({ items: await database(c.env).urunjawabMine(c.get('user').id) })
