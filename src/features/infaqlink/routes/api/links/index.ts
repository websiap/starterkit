import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clampInt } from '@/features/infaqlink/sql'
export const GET: Handler<Env> = async c => c.json(await database(c.env).infaqlinkListPublicLinks(clampInt(c.req.query('limit') ?? 20, 20, 1, 100), clampInt(c.req.query('offset') ?? 0, 0, 0, 1000000)))

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
