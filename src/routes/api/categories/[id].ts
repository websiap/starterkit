import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { deleteCategory } from '@/features/categories/server'
export { POST as PUT } from './index'

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return c.json({ error: 'ID tidak valid.' }, 400)
  const deleted = await deleteCategory(c.env.DB, Number(id))
  if (!deleted) return c.json({ error: 'Kategori tidak ditemukan.' }, 404)
  return c.json({ deleted: true })
}
