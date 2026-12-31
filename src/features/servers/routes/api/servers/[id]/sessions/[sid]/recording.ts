import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { DELETED_SERVERS, parseId, recordingPrefix } from '@/features/servers/contract'
import { badId } from '@/features/servers/relay-client'

/**
 * A session's recording (asciicast v2): its chunks from R2 joined in order, streamed. An admin may play any session,
 * a member their own. `deleted` instead of the server's id: a session of a deleted server, for admins.
 */
export const GET: Handler<Env> = async c => {
  const { id: userId, role } = c.get('user')
  const deleted = role === 'admin' && c.req.param('id') === DELETED_SERVERS
  const id = deleted ? null : parseId(c.req.param('id'))
  const sessionId = parseId(c.req.param('sid'))
  if ((id === null && !deleted) || sessionId === null) return badId(c)
  const recording = await database(c.env).serversRecording({ id: userId, role }, id, sessionId)
  if (!recording) return c.json({ error: 'Sesi tidak ditemukan.' }, 404)
  if (!recording.available) return c.json({ error: 'Rekaman sudah dihapus (lebih dari 90 hari).' }, 410)
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const page = await c.env.RECORDINGS.list({ prefix: recordingPrefix(sessionId), cursor })
    keys.push(...page.objects.map(object => object.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  if (!keys.length) return c.json({ error: 'File rekaman tidak ada di penyimpanan. Rekaman mungkin sudah dihapus, atau baris ini kembali dari backup yang tidak menyimpan file rekaman.' }, 404)
  keys.sort()
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  void (async () => {
    try {
      for (const key of keys) {
        const object = await c.env.RECORDINGS.get(key)
        if (object) await object.body.pipeTo(writable, { preventClose: true })
      }
      await writable.close()
    } catch (error) { await writable.abort(error) }
  })()
  return c.body(readable, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
}
