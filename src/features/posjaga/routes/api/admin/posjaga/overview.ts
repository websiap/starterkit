import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?from=`: the start of the admin's day, in epoch seconds. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).posjagaOverview(Number(c.req.query('from')) || Math.floor(Date.now() / 1000) - 86400))
