import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseCuratedInput } from '@/features/sebarayat/contract'
import { invalidateCuratedCache } from '@/features/sebarayat/cache'

export const PUT: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const input = parseCuratedInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data ayat pilihan tidak valid.' }, 400)
  const item = await database(c.env).sebarayatSaveCurated(input, id)
  if (!item) return c.json({ error: 'Ayat pilihan tidak ditemukan.' }, 404)
  invalidateCuratedCache()
  return c.json({ item })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const ok = await database(c.env).sebarayatDeleteCurated(id)
  if (!ok) return c.json({ error: 'Ayat pilihan tidak ditemukan.' }, 404)
  invalidateCuratedCache()
  return c.json({ ok: true })
}
