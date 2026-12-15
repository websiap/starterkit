import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseReciterInput } from '@/features/sebarayat/contract'
import { invalidateRecitersCache } from '@/features/sebarayat/cache'

export const PUT: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const input = parseReciterInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data qari tidak valid.' }, 400)
  const res = await database(c.env).sebarayatSaveReciter(input, id)
  if (!res.ok) {
    return c.json(
      { error: res.reason === 'duplicate_slug' ? 'Slug qari sudah digunakan.' : 'Qari tidak ditemukan.' },
      res.reason === 'duplicate_slug' ? 409 : 404,
    )
  }
  invalidateRecitersCache()
  return c.json({ item: res.item })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const ok = await database(c.env).sebarayatDeleteReciter(id)
  if (!ok) return c.json({ error: 'Qari tidak ditemukan.' }, 404)
  invalidateRecitersCache()
  return c.json({ ok: true })
}
