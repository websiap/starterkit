import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bad, idParam, invalidId, positiveId } from '@/features/feedback/http'

/**
 * `?productId=`: "Hapus data pengguna". Deletes the visitor, the guests merged into them, their conversations, votes,
 * and answers; their posts and comments stay with no author.
 */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const productId = positiveId(c.req.query('productId'))
  if (productId === null) return bad(c, 'Pilih produknya.')
  const result = await database(c.env).feedbackDeleteVisitor(productId, id)
  return result ? c.json({ deleted: true }) : c.json({ error: 'Pengguna tidak ditemukan.' }, 404)
}
