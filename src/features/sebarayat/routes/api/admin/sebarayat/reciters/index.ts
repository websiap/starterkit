import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseReciterInput } from '@/features/sebarayat/contract'
import { invalidateRecitersCache } from '@/features/sebarayat/cache'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sebarayatListReciters(false)
  return c.json({ items })
}

export const POST: Handler<Env> = async (c) => {
  const input = parseReciterInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data qari tidak valid.' }, 400)
  const res = await database(c.env).sebarayatSaveReciter(input)
  if (!res.ok) return c.json({ error: 'Slug qari sudah digunakan.' }, 409)
  invalidateRecitersCache()
  return c.json({ item: res.item }, 201)
}
