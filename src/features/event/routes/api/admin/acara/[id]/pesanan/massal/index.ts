import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseBulkOrder, type BulkResult } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Tambah massal: everyone is added, or no one. A full ticket or date answers 409 with `full: true` unless `override`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseBulkOrder(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventCreateBulkOrder(id, input, c.get('user').username, new URL(c.req.url).origin)
  if (result === null) return eventMissing(c)
  if (typeof result === 'string') return bad(c, result)
  if ('full' in result) return c.json({ error: result.full, full: true }, 409)
  return c.json({ orders: result.orders } satisfies BulkResult, 201)
}
