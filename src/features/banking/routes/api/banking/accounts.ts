import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Every cash and bank account (no sub-accounts) with its balance, for the Kas & Bank page. */
export const GET: Handler<Env> = async (c) => c.json({ items: await database(c.env).bankingAccounts() })
