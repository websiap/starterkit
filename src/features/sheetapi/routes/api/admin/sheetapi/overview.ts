import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json({ ...await database(c.env).sheetapiOverview(), base_url: new URL('/api/v1', c.req.url).href })
