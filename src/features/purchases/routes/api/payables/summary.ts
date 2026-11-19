import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** What the home page shows: payables today and the oldest overdue bills (null before the books are set up). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).purchasesPayablesHome())
