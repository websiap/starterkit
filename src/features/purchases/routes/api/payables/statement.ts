import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'

/** `?contact=<vendor id>&from=&to=`: the vendor's statement of account for the period. */
export const GET: Handler<Env> = async (c) => {
  const search = new URL(c.req.url).searchParams
  const contact = Number(search.get('contact'))
  if (!Number.isSafeInteger(contact) || contact < 1) return c.json({ error: 'Pemasok tidak valid.', field: 'contact' }, 400)
  const period = parsePeriod(search)
  if ('error' in period) return c.json(period, 400)
  const statement = await database(c.env).purchasesVendorStatement(contact, period)
  return statement ? c.json(statement) : c.json({ error: 'Pemasok tidak ditemukan.' }, 404)
}
