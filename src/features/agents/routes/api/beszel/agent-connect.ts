// Beszel agent WebSocket endpoint (matched by serverApi prefix `/api/beszel`).
// Validates X-Token and X-Beszel headers, signs the token inside Db using the
// encrypted hub key, and forwards the WebSocket upgrade to the single AgentHub DO.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sha256Hex } from '@/features/agents/crypto'
import { HUB_HEADERS, HUB_KEY_MISSING_ERROR, HUB_NAME, isValidSemver, isValidToken } from '@/features/agents/contract'

export const GET: Handler<Env> = async c => {
  const token = c.req.header('X-Token')
  const agentVersion = c.req.header('X-Beszel')

  if (!isValidToken(token) || !agentVersion) {
    return c.text('', 400)
  }

  const tokenHash = await sha256Hex(token)
  const system = await database(c.env).agentsFindSystemByTokenHash(tokenHash)
  if (!system) {
    return c.text('Invalid token', 401)
  }

  if (!isValidSemver(agentVersion)) {
    return c.text('Invalid agent version', 401)
  }

  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected WebSocket upgrade', 426)
  }

  const signed = await database(c.env).agentsSignToken(token)
  if (!signed.ok) {
    const message = signed.error === 'key_missing' ? HUB_KEY_MISSING_ERROR : 'Hub key unavailable'
    return c.text(message, 503)
  }

  return c.env.AGENT_HUB.getByName(HUB_NAME).fetch(new Request(c.req.url, {
    headers: {
      Upgrade: 'websocket',
      [HUB_HEADERS.systemId]: String(system.id),
      [HUB_HEADERS.tokenHash]: tokenHash,
      [HUB_HEADERS.agentVersion]: agentVersion,
      [HUB_HEADERS.signature]: signed.signature,
    },
  }))
}
