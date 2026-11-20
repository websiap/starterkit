import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isDate } from '@/features/ledger/contract'

/** `?items=1,2&date=2026-02-12&exclude=invoice:5`: the most of each item a document dated then can take out, not counting the document being edited. */
export const GET: Handler<Env> = async (c) => {
  const date = c.req.query('date') ?? ''
  const ids = (c.req.query('items') ?? '').split(',').filter(Boolean).map(Number)
  if (!isDate(date) || ids.length === 0 || ids.length > 100 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return c.json({ error: 'Data tidak valid.' }, 400)
  const match = /^([a-z_]{1,40}):(\d{1,12})$/.exec(c.req.query('exclude') ?? '')
  return c.json({ items: await database(c.env).inventoryAvailability(ids, date, match ? match[1]! : null, match ? Number(match[2]) : null) })
}
