import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The administrator's verification queue (`kind`, `status` facets).
export const GET: Handler<Env> = async (c) => {
  const page = await database(c.env).donationsListVerifications(c.get('user').id, new URL(c.req.url).search)
  if ('error' in page) return c.json({ error: page.error }, page.status)
  return c.json(page)
}
