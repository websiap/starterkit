import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isDate } from '@/features/ledger/contract'

/** `?date=`: Umur piutang as of the date (every customer, what they owe by age, and their unapplied credit). */
export const GET: Handler<Env> = async (c) => {
  const date = c.req.query('date')
  if (!isDate(date)) return c.json({ error: 'Tanggal tidak valid.', field: 'date' }, 400)
  return c.json(await database(c.env).salesArAging(date))
}
