import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { relayOf } from '@/features/servers/relay-client'
import { AGENT, RELAY_HEADERS } from '@/features/servers/relay'
import { parseAgentCredential, sha256 } from '@/features/servers/secrets'

/** The agent's WebSocket, with `Authorization: Bearer <serverId>.<secret>`; handed to the server's relay once checked. */
export const GET: Handler<Env> = async c => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  const credential = parseAgentCredential(c.req.header('Authorization'))
  if (!credential || !await database(c.env).serversAgentAllowed(credential.serverId, await sha256(credential.secret))) {
    return c.json({ error: 'Kredensial agent tidak valid.' }, 401)
  }
  return relayOf(c.env, credential.serverId).fetch(new Request(c.req.url, {
    headers: { Upgrade: 'websocket', [RELAY_HEADERS.serverId]: String(credential.serverId), [RELAY_HEADERS.role]: AGENT },
  }))
}
