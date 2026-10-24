import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCategory } from '@/features/categories/contract'
import { listCategories, saveCategory } from '@/features/categories/server'

export const GET: Handler<Env> = async (c) => c.json(await listCategories(c.env.DB))

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if ((c.req.method === 'PUT' && !id) || (c.req.method === 'POST' && id)) return c.notFound()
  if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) return c.json({ error: 'ID tidak valid.' }, 400)
  const category = parseCategory(await c.req.json().catch(() => null))
  if (!category) return c.json({ error: 'Isi nama kategori (maks. 80) dan slug (a-z, 0-9, tanda -; maks. 160) yang valid.' }, 400)
  const result = await saveCategory(c.env.DB, category, id ? Number(id) : undefined)
  if ('error' in result) {
    if (result.error === 'not_found') return c.json({ error: 'Kategori tidak ditemukan.' }, 404)
    return c.json({ error: 'Nama atau slug kategori sudah digunakan.' }, 409)
  }
  return c.json(result.category, id ? 200 : 201)
}
