import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isDate } from '@/features/ledger/contract'

/** `?item=&from=&to=&limit=`: one item's movements, oldest first, with the balance after each (`from`, `to`, `limit` optional; the newest rows are kept). */
export const GET: Handler<Env> = async (c) => {
  const item = Number(c.req.query('item'))
  const from = c.req.query('from') ?? null
  const to = c.req.query('to') ?? null
  const limit = Number(c.req.query('limit') ?? 500)
  if (!Number.isSafeInteger(item) || item <= 0) return c.json({ error: 'Barang tidak valid.', field: 'item' }, 400)
  if ((from !== null && !isDate(from)) || (to !== null && !isDate(to)) || (from && to && from > to)) return c.json({ error: 'Periode tidak valid.', field: 'from' }, 400)
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2000) return c.json({ error: 'Batas tidak valid.', field: 'limit' }, 400)
  const movements = await database(c.env).inventoryItemMovements(item, from, to, limit)
  return movements ? c.json(movements) : c.json({ error: 'Barang persediaan tidak ditemukan.' }, 404)
}
