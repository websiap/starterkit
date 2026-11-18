import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../../http'

/** One earlier version's title and body. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  const versionId = idParam(c, 'versionId')
  if (!id || !versionId) return c.json({ error: 'Versi tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimDocVersion(userIdOf(c), id, versionId))
}
