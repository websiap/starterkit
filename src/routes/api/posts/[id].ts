import type { Handler } from 'hono'
import type { Env } from '@/server/types'
export { save as PUT } from '@/server/posts'

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return c.json({ error: 'ID tidak valid.' }, 400)
  const deleted = await c.env.DB.prepare('DELETE FROM posts WHERE id = ? RETURNING id').bind(Number(id)).first()
  if (!deleted) return c.json({ error: 'Artikel tidak ditemukan.' }, 404)
  return c.json({ deleted: true })
}
