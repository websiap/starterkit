import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Kurangi Stok / Kembalikan Stok on an order: `{ action: 'reduce' | 'restore' }`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { action?: unknown } | null
  if (body?.action !== 'reduce' && body?.action !== 'restore') return invalidRequest(c)
  const result = await database(c.env).shopkitOrderStockAction(c.get('user').id, c.req.param('number') ?? '', body.action)
  if (!result) return notFound(c, 'Pesanan')
  return 'ok' in result ? c.json(result) : 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
