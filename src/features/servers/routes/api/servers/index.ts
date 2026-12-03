import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The servers the user may reach: every one for an admin, the granted ones for a member. */
export const GET: Handler<Env> = async c => {
  const { id, role } = c.get('user')
  return c.json(await database(c.env).serversList({ id, role }))
}
