// Admin-only fingerprint reset route (/api/admin/servers/:id/reset-fingerprint).
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseServerId, SERVER_ERRORS } from '@/features/agents/contract'

export const POST: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const result = await database(c.env).agentsResetFingerprint(id)
  if (!result.ok) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  return c.json({ ok: true })
}
