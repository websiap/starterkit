import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export { POST as PUT } from './index'

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return c.json({ error: 'ID tidak valid.' }, 400)
  const result = await database(c.env).cmsDeletePage(Number(id))
  if ('error' in result) {
    if (result.error === 'not_found') return c.json({ error: 'Halaman tidak ditemukan.' }, 404)
    return c.json({ error: 'Halaman masih memiliki anak. Pindahkan atau hapus anak terlebih dahulu.' }, 409)
  }
  return c.json(result)
}
