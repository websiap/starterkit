// Admin-only token rotation route (/api/admin/servers/:id/token).
// Invalidates old token, clears fingerprint, disconnects active agent, and returns the new token once.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import {
  generateAgentToken,
  HUB_NAME,
  parseServerId,
  SERVER_ERRORS,
  toServerView,
  type ServerCredentialsResponse,
} from '@/features/agents/contract'
import { sha256Hex } from '@/features/agents/crypto'

export const POST: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const token = generateAgentToken()
  const tokenHash = await sha256Hex(token)
  const rotated = await database(c.env).agentsRotateToken(id, tokenHash)
  if (!rotated.ok) return c.json({ error: rotated.error }, rotated.status)

  await c.env.AGENT_HUB.getByName(HUB_NAME).disconnectSystem(id, 'Token replaced')

  const res: ServerCredentialsResponse = {
    server: toServerView(rotated.system),
    token,
    publicKeySsh: rotated.publicKeySsh,
    hubUrl: new URL(c.req.url).origin,
  }
  return c.json(res)
}
