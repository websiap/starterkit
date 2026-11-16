import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** GET /api/admin/bridge: merchants, GoBiz sessions, invoices, and callbacks across all users. Admins only (middleware). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).gbBridgeOverview())
