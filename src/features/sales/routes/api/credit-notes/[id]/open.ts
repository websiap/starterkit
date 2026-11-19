import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId } from '@/features/ledger/http'

/** What the credit note can be applied to now: the customer's open invoices and opening balance. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const open = await database(c.env).salesCreditOpen(id)
  return open ? c.json(open) : c.json({ error: 'Nota kredit tidak ditemukan.' }, 404)
}
