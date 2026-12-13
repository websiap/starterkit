import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Order > Tertinggal: the records, newest first, and when the reminder email goes out. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [items, reminder] = await Promise.all([db.shopkitAbandoned(), db.shopkitAbandonedReminder()])
  return c.json({ items, reminder })
}

/** `{ reminder }`: minutes as text, or 'never'. */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { reminder?: unknown } | null
  if (typeof body?.reminder !== 'string') return invalidRequest(c)
  const result = await database(c.env).shopkitSetAbandonedReminder(body.reminder)
  return result ? c.json(result) : invalidRequest(c)
}
