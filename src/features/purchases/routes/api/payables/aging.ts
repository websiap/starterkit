import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isDate } from '@/features/ledger/contract'

/** `?date=`: Umur hutang as of the date (every vendor, what we owe by age, and the credit we have not used). */
export const GET: Handler<Env> = async (c) => {
  const date = c.req.query('date')
  if (!isDate(date)) return c.json({ error: 'Tanggal tidak valid.', field: 'date' }, 400)
  return c.json(await database(c.env).purchasesApAging(date))
}
