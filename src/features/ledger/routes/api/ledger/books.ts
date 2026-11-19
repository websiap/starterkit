import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The books (null before setup), the currencies, and today in the books' time zone. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).ledgerBooks())
