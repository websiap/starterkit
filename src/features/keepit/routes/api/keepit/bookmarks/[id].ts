import type { Handler } from 'hono'
import { detailOf } from '@/features/keepit/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

const MISSING = { error: 'Bookmark tidak ditemukan.' }

export const GET: Handler<Env> = async c => {
  const bookmark = await database(c.env).keepitGetBookmark(c.get('user').id, c.req.param('id')!)
  return 'error' in bookmark ? c.json(MISSING, 404) : c.json(detailOf(bookmark))
}

export const DELETE: Handler<Env> = async c => {
  const failure = await database(c.env).keepitDeleteBookmark(c.get('user').id, c.req.param('id')!)
  return failure ? c.json(MISSING, 404) : c.json({ deleted: true })
}
