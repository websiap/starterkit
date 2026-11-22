import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The forwarding's state for the admin page. Under /api/admin, so admins only. Never the token. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mailboxTelegramStatus())
