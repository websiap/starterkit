import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId } from '../../../../../contract'
import { answer, idParam, userIdOf } from '../../../../../http'

/** A folder of Dokumen & File (`?folder=<id>`, the root without it); `?archived=1` for archived items. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  const folder = c.req.query('folder') ? positiveId(c.req.query('folder')) : null
  return answer(c, await database(c.env).ruangtimFolder(userIdOf(c), id, folder, c.req.query('archived') === '1'))
}
