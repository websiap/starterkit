import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCategory, type Category } from '@/posts'

export const save: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if ((c.req.method === 'PUT' && !id) || (c.req.method === 'POST' && id)) return c.notFound()
  if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) return c.json({ error: 'ID tidak valid.' }, 400)
  const category = parseCategory(await c.req.json().catch(() => null))
  if (!category) return c.json({ error: 'Isi nama kategori (maks. 80) dan slug (a-z, 0-9, tanda -; maks. 160) yang valid.' }, 400)
  try {
    const query = id
      ? c.env.DB.prepare('UPDATE categories SET name = ?, slug = ? WHERE id = ? RETURNING *').bind(category.name, category.slug, Number(id))
      : c.env.DB.prepare('INSERT INTO categories (name, slug) VALUES (?, ?) RETURNING *').bind(category.name, category.slug)
    const saved = await query.first<Omit<Category, 'post_count'>>()
    if (!saved) return c.json({ error: 'Kategori tidak ditemukan.' }, 404)
    const count = await c.env.DB.prepare('SELECT count(*) AS post_count FROM posts WHERE category_id = ?').bind(saved.id).first<{ post_count: number }>()
    return c.json({ ...saved, post_count: count!.post_count }, id ? 200 : 201)
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: categories\.(name|slug)/.test(error.message)) {
      return c.json({ error: 'Nama atau slug kategori sudah digunakan.' }, 409)
    }
    throw error
  }
}
