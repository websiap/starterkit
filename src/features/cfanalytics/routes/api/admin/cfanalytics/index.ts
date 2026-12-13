import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** GET /api/admin/cfanalytics: usage snapshot for every account, sorted by highest Free-plan quota share first. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cfanalyticsList())
