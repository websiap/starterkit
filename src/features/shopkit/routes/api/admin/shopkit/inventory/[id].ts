import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { PRODUCT_LIMITS } from '@/features/shopkit/contract'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** `{ mode: 'add', qty }` adds (qty ≠ 0, may be negative); `{ mode: 'set', qty }` sets the stock. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const input = await jsonInput(c)
  const mode = input?.mode, qty = input?.qty
  const max = PRODUCT_LIMITS.stock
  if (id === null || (mode !== 'add' && mode !== 'set') || !Number.isInteger(qty) || Math.abs(qty as number) > max || (mode === 'add' && qty === 0)) return invalidRequest(c)
  const row = await database(c.env).shopkitAdjustStock(c.get('user').id, id, mode, qty as number)
  return row ? c.json(row) : notFound(c, 'Stok')
}
