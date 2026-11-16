import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePage } from '@/features/cms/pages/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  return c.json(await database(c.env).cmsListPages())
}

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if ((c.req.method === 'PUT' && !id) || (c.req.method === 'POST' && id)) return c.notFound()
  if (id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) return c.json({ error: 'ID tidak valid.' }, 400)
  const page = parsePage(await c.req.json().catch(() => null))
  if (!page) return c.json({ error: 'Isi judul (maks. 200), slug (a-z, 0-9, tanda -; maks. 160), konten (maks. 100.000), status, dan induk yang valid.' }, 400)
  const result = await database(c.env).cmsSavePage(page, id ? Number(id) : undefined)
  if ('error' in result) {
    if (result.error === 'not_found') return c.json({ error: 'Halaman tidak ditemukan.' }, 404)
    if (result.error === 'parent_missing') return c.json({ error: 'Halaman induk tidak ditemukan.' }, 400)
    if (result.error === 'slug_conflict') return c.json({ error: 'Slug sudah digunakan pada induk ini. Pilih alamat lain.' }, 409)
    if (result.error === 'cycle') return c.json({ error: 'Halaman tidak dapat menjadi induk dirinya sendiri atau leluhurnya.' }, 409)
    return c.json({ error: 'Alamat akar ini dicadangkan. Pilih slug lain.' }, 409)
  }
  return c.json(result.page, id ? 200 : 201)
}
