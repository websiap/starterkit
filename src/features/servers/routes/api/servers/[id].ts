import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseId, type ServerDetail } from '@/features/servers/contract'
import { badId, notFound, withMetrics } from '@/features/servers/relay-client'

/** A server the user may reach, with its running sessions (everyone's for an admin, their own for a member). */
export const GET: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const { id: userId, role } = c.get('user')
  const db = database(c.env)
  const server = await db.serversGet({ id: userId, role }, id)
  if (!server) return notFound(c)
  return c.json({ server: await withMetrics(c.env, server), sessions: await db.serversOpenSessions({ id: userId, role }, id) } satisfies ServerDetail)
}
