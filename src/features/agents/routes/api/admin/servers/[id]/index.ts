// Admin-only server rename & delete routes (/api/admin/servers/:id).
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { HUB_NAME, parseServerId, parseSystemName, SERVER_ERRORS, toServerView } from '@/features/agents/contract'

export const PATCH: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const body = await c.req.json<{ name?: unknown }>().catch(() => ({})) as { name?: unknown }
  const parsed = parseSystemName(body.name)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)

  const updated = await database(c.env).agentsRenameSystem(id, parsed.name)
  if (!updated.ok) return c.json({ error: updated.error }, updated.status)

  return c.json({ server: toServerView(updated.system) })
}

export const DELETE: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const deleted = await database(c.env).agentsDeleteSystem(id)
  if (!deleted) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  await c.env.AGENT_HUB.getByName(HUB_NAME).disconnectSystem(id, 'Server deleted')
  return c.json({ ok: true })
}
