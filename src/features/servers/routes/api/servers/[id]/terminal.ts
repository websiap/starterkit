import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { parseId, parseSize, TERMINAL_CLOSE } from '@/features/servers/contract'
import { relayOf } from '@/features/servers/relay-client'
import { RELAY_HEADERS, RESUME, TERMINAL } from '@/features/servers/relay'

/** Nothing to resume. Told with a close code: a browser cannot read why a WebSocket handshake failed. */
function gone(): Response {
  const pair = new WebSocketPair()
  pair[1].accept()
  pair[1].close(TERMINAL_CLOSE.gone, 'Sesi sudah berakhir')
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/**
 * Step two: the terminal's WebSocket, same origin only (browsers send cookies on cross-site WebSocket requests).
 * It claims the pending session `?session=` of this user, then the server's relay takes the socket. With `resume=1` it
 * comes back to a running session of this login session instead; `received`: how many output bytes the page has.
 */
export const GET: Handler<Env> = async c => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  const id = parseId(c.req.param('id'))
  const sessionId = parseId(c.req.query('session'))
  const size = parseSize(c.req.query('cols'), c.req.query('rows'))
  if (id === null || sessionId === null || !size) return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const { id: userId, role } = c.get('user')
  const viewer = { id: userId, role }
  const headers: Record<string, string> = {
    Upgrade: 'websocket',
    [RELAY_HEADERS.serverId]: String(id),
    [RELAY_HEADERS.sessionId]: String(sessionId),
    [RELAY_HEADERS.cols]: String(size.cols),
    [RELAY_HEADERS.rows]: String(size.rows),
  }
  const relay = relayOf(c.env, id)
  if (c.req.query('resume') === '1') {
    const running = await database(c.env).serversResumeSession(sessionToken(c), viewer, id, sessionId)
    if (!running) return gone()
    const response = await relay.fetch(new Request(c.req.url, { headers: {
      ...headers,
      [RELAY_HEADERS.role]: RESUME,
      [RELAY_HEADERS.login]: running.login,
      [RELAY_HEADERS.received]: c.req.query('received') ?? '',
    } }))
    return response.status === 404 ? gone() : response
  }
  const limits = await database(c.env).serversStartSession(sessionToken(c), viewer, id, sessionId)
  if (!limits) return c.json({ error: 'Sesi tidak ditemukan atau kedaluwarsa. Buka terminal lagi.' }, 404)
  return relay.fetch(new Request(c.req.url, { headers: {
    ...headers,
    [RELAY_HEADERS.role]: TERMINAL,
    [RELAY_HEADERS.login]: limits.login,
    [RELAY_HEADERS.linuxUser]: limits.linuxUser,
    [RELAY_HEADERS.idleMs]: String(limits.idleMs),
    [RELAY_HEADERS.maxMs]: String(limits.maxMs),
  } }))
}
