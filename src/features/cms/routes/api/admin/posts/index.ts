import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePost } from '@/features/cms/posts/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  return c.json(await database(c.env).cmsListPosts(new URL(c.req.url).search))
}

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if ((c.req.method === 'PUT' && !id) || (c.req.method === 'POST' && id)) return c.notFound()
  if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) return c.json({ error: 'ID tidak valid.' }, 400)
  const post = parsePost(await c.req.json().catch(() => null))
  if (!post) return c.json({ error: 'Isi judul (maks. 200), slug (a-z, 0-9, tanda -; maks. 160), konten (maks. 100.000), dan status yang valid.' }, 400)
  const result = await database(c.env).cmsSavePost(post, id ? Number(id) : undefined)
  if ('error' in result) {
    if (result.error === 'not_found') return c.json({ error: 'Artikel tidak ditemukan.' }, 404)
    if (result.error === 'slug_conflict') return c.json({ error: 'Slug sudah digunakan. Pilih alamat lain.' }, 409)
    return c.json({ error: 'Kategori tidak ditemukan.' }, 400)
  }
  return c.json(result.post, id ? 200 : 201)
}
