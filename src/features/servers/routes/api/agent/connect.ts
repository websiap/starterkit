import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { relayOf } from '@/features/servers/relay-client'
import { AGENT, RELAY_HEADERS } from '@/features/servers/relay'
import { parseAgentCredential, sha256 } from '@/features/servers/secrets'

/**
 * The agent's WebSocket, with `Authorization: Bearer <serverId>.<secret>`; handed to the server's relay once checked.
 * Connecting with a valid pending credential atomically replaces the old one and marks the upgrade so the relay
 * revokes the old agent socket before accepting this one.
 */
export const GET: Handler<Env> = async c => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  const credential = parseAgentCredential(c.req.header('Authorization'))
  if (!credential) return c.json({ error: 'Kredensial agent tidak valid.' }, 401)
  const auth = await database(c.env).serversConnectAgent(credential.serverId, await sha256(credential.secret))
  if (!auth.allowed) return c.json({ error: 'Kredensial agent tidak valid.' }, 401)
  return relayOf(c.env, credential.serverId).fetch(new Request(c.req.url, {
    headers: {
      Upgrade: 'websocket',
      [RELAY_HEADERS.serverId]: String(credential.serverId),
      [RELAY_HEADERS.role]: AGENT,
      ...(auth.promoted ? { [RELAY_HEADERS.promoted]: '1' } : {}),
    },
  }))
}
