import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const GET: Handler<Env> = async c => c.json(await database(c.env).infaqlinkPaymentStatus(c.req.param('id')!))

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
