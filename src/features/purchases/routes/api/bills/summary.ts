import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The counts of the list's tabs and the open and overdue balances. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).purchasesBillCounts())
