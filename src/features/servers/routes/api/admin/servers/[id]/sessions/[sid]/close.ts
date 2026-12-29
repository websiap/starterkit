import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseId } from '@/features/servers/contract'
import { badId, relayOf } from '@/features/servers/relay-client'

/** An admin closes a running terminal session on a server. */
export const POST: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const sessionId = parseId(c.req.param('sid'))
  if (id === null || sessionId === null) return badId(c)
  if (!await database(c.env).serversIsOpenSession(id, sessionId)) return c.json({ error: 'Sesi tidak ditemukan atau sudah berakhir.' }, 404)
  await relayOf(c.env, id).closeSessions([sessionId])
  return c.json({ closed: true })
}
