import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** What the home page shows: receivables today and the oldest overdue invoices (null before the books are set up). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).salesReceivablesHome())
