import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

/** `{ ids }`: every slide id once, in the new order (drag and drop). */
export const PUT: Handler<Env> = async (c) => {
  const ids = (await jsonInput(c))?.ids
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every(value => Number.isSafeInteger(value))) return c.json({ error: 'Urutan tidak valid.' }, 400)
  const result = await database(c.env).mizwalaReorderSlides(ids as number[])
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
