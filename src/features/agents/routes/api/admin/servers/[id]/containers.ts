// Admin-only on-demand Docker container list (/api/admin/servers/:id/containers).
// Containers are fetched directly from the connected agent via AgentHub (10 s timeout) and never stored.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { HUB_NAME, parseServerId, SERVER_ERRORS, type ContainersResponse } from '@/features/agents/contract'

export const GET: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const system = await database(c.env).agentsFindSystemById(id)
  if (!system) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const result = await c.env.AGENT_HUB.getByName(HUB_NAME).fetchContainers(id)
  if (!result.ok) {
    const status = result.error === 'timeout' ? 504 : 503
    return c.json({ error: result.message }, status)
  }

  const body: ContainersResponse = { containers: result.containers }
  return c.json(body)
}
