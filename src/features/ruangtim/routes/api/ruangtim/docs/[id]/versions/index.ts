import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../../http'

/** Earlier versions, newest first (kept 30 days, at most 20). */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Dokumen tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimDocVersions(userIdOf(c), id))
}
