import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isDate } from '@/features/ledger/contract'

/** `?date=&zero=1`: what each inventory item holds at the end of the date, by inventory account, checked against the ledger. */
export const GET: Handler<Env> = async (c) => {
  const date = c.req.query('date') ?? ''
  if (!isDate(date)) return c.json({ error: 'Tanggal tidak valid.', field: 'date' }, 400)
  return c.json(await database(c.env).inventoryValuation(date, c.req.query('zero') === '1'))
}
