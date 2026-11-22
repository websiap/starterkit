import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** For the Email Routing guide in /admin. Under /api/admin, so admins only. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mailboxSetupStatus())
