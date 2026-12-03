import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { parseId, parseSize } from '@/features/servers/contract'
import { relayOf } from '@/features/servers/relay-client'
import { RELAY_HEADERS, TERMINAL } from '@/features/servers/relay'

/**
 * Step two: the terminal's WebSocket, same origin only (browsers send cookies on cross-site WebSocket requests).
 * It claims the pending session `?session=` of this user, then the server's relay takes the socket.
 */
export const GET: Handler<Env> = async c => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  const id = parseId(c.req.param('id'))
  const sessionId = parseId(c.req.query('session'))
  const size = parseSize(c.req.query('cols'), c.req.query('rows'))
  if (id === null || sessionId === null || !size) return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const { id: userId, role } = c.get('user')
  const limits = await database(c.env).serversStartSession(sessionToken(c), { id: userId, role }, id, sessionId)
  if (!limits) return c.json({ error: 'Sesi tidak ditemukan atau kedaluwarsa. Buka terminal lagi.' }, 404)
  return relayOf(c.env, id).fetch(new Request(c.req.url, {
    headers: {
      Upgrade: 'websocket',
      [RELAY_HEADERS.serverId]: String(id),
      [RELAY_HEADERS.role]: TERMINAL,
      [RELAY_HEADERS.sessionId]: String(sessionId),
      [RELAY_HEADERS.idleMs]: String(limits.idleMs),
      [RELAY_HEADERS.maxMs]: String(limits.maxMs),
      [RELAY_HEADERS.cols]: String(size.cols),
      [RELAY_HEADERS.rows]: String(size.rows),
    },
  }))
}
