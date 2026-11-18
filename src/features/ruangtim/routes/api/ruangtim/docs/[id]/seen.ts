import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** "Dilihat oleh": I opened the document. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Dokumen tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimMarkDocSeen(userIdOf(c), id))
}
