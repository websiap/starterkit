import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { withMetrics } from '@/features/servers/relay-client'

/** The servers the user may reach (every one for an admin, the granted ones for a member), with their latest metrics. */
export const GET: Handler<Env> = async c => {
  const { id, role } = c.get('user')
  const servers = await database(c.env).serversList({ id, role })
  return c.json(await Promise.all(servers.map(server => withMetrics(c.env, server))))
}
