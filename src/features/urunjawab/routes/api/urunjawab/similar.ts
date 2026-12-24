import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { LIMITS } from '../../../contract'

export const GET: Handler<Env> = async c => c.json({ items: await database(c.env).urunjawabSimilar((c.req.query('q') ?? '').slice(0, LIMITS.title[1])) })
