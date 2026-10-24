import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePost, type Post } from '@/posts'

export const save: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if ((c.req.method === 'PUT' && !id) || (c.req.method === 'POST' && id)) return c.notFound()
  if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) return c.json({ error: 'ID tidak valid.' }, 400)
  const post = parsePost(await c.req.json().catch(() => null))
  if (!post) return c.json({ error: 'Isi judul (maks. 200), slug (a-z, 0-9, tanda -; maks. 160), konten (maks. 100.000), dan status yang valid.' }, 400)
  if (post.category_id !== null && !await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(post.category_id).first()) {
    return c.json({ error: 'Kategori tidak ditemukan.' }, 400)
  }
  try {
    const query = id
      ? c.env.DB.prepare("UPDATE posts SET title = ?, slug = ?, content = ?, status = ?, category_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING *").bind(post.title, post.slug, post.content, post.status, post.category_id, Number(id))
      : c.env.DB.prepare('INSERT INTO posts (title, slug, content, status, category_id) VALUES (?, ?, ?, ?, ?) RETURNING *').bind(post.title, post.slug, post.content, post.status, post.category_id)
    const saved = await query.first<Post>()
    if (!saved) return c.json({ error: 'Artikel tidak ditemukan.' }, 404)
    return c.json(saved, id ? 200 : 201)
  } catch (error) {
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: posts.slug')) {
      return c.json({ error: 'Slug sudah digunakan. Pilih alamat lain.' }, 409)
    }
    if (error instanceof Error && error.message.includes('FOREIGN KEY constraint failed')) {
      return c.json({ error: 'Kategori tidak ditemukan.' }, 400)
    }
    throw error
  }
}
