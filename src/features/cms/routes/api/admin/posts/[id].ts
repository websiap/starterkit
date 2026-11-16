import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export { POST as PUT } from './index'

const postId = (id: string | undefined) => id && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null

export const GET: Handler<Env> = async (c) => {
  const id = postId(c.req.param('id'))
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  const post = await database(c.env).cmsGetPost(id)
  return post ? c.json(post) : c.json({ error: 'Artikel tidak ditemukan.' }, 404)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return c.json({ error: 'ID tidak valid.' }, 400)
  if (!await database(c.env).cmsDeletePost(Number(id))) return c.json({ error: 'Artikel tidak ditemukan.' }, 404)
  return c.json({ deleted: true })
}
