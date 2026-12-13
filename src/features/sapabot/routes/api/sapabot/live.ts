import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { sessionHash } from '@/features/auth/server'
import { LIVE_PATH, SESSION_HASH_HEADER } from '@/features/sapabot/live'

export const GET: Handler<Env> = async (c) => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Memerlukan upgrade WebSocket.' }, 426)
  }
  const token = sessionToken(c)
  const hash = token ? await sessionHash(token) : ''
  const url = new URL(c.req.url)
  url.pathname = LIVE_PATH
  const headers = new Headers(c.req.raw.headers)
  if (hash) headers.set(SESSION_HASH_HEADER, hash)
  return database(c.env).fetch(new Request(url.toString(), { headers }))
}
