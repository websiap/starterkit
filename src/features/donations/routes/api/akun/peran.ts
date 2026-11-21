import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// What the signed-in person may do in the domain, for choosing menus. Every route checks again for itself.
export const GET: Handler<Env> = async (c) => {
  const roles = await database(c.env).donationsMyRoles(c.get('user').id)
  if ('error' in roles) return c.json({ error: roles.error }, roles.status)
  return c.json(roles)
}
