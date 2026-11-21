import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The administrator's member list: accounts with their domain role, and parties whose login was deleted.
export const GET: Handler<Env> = async (c) => {
  const page = await database(c.env).donationsListMembers(c.get('user').id, new URL(c.req.url).search)
  if ('error' in page) return c.json({ error: page.error }, page.status)
  return c.json(page)
}
