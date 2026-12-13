import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseCuratedInput } from '@/features/sebarayat/contract'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sebarayatListCurated(false)
  return c.json({ items })
}

export const POST: Handler<Env> = async (c) => {
  const input = parseCuratedInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data ayat pilihan tidak valid.' }, 400)
  const item = await database(c.env).sebarayatSaveCurated(input)
  return c.json({ item }, 201)
}
