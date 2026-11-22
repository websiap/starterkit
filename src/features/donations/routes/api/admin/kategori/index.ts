import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The categories of the campaigns, in display order, with how many campaigns use each.
export const GET: Handler<Env> = async (c) => {
  const categories = await database(c.env).donationsCategories(c.get('user').id)
  if ('error' in categories) return c.json({ error: categories.error }, categories.status)
  return c.json({ categories })
}

// Adds one: `{ name }`.
export const POST: Handler<Env> = async (c) => {
  const categories = await database(c.env).donationsCreateCategory(c.get('user').id, (await c.req.json().catch(() => null))?.name)
  if ('error' in categories) return c.json({ error: categories.error }, categories.status)
  return c.json({ categories })
}
