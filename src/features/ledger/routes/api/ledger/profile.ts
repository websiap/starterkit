import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The business profile printed on documents (any signed-in account prints). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).ledgerProfile())
