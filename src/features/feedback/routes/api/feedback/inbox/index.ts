import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INBOX_FILTERS, type InboxFilter } from '@/features/feedback/contract'
import { bad, positiveId } from '@/features/feedback/http'

/** `?productId&filter&q&cursor`: Inbox conversations of one product, or of all live ones without `productId`. */
export const GET: Handler<Env> = async (c) => {
  const { productId: rawProduct, filter: rawFilter = 'open', q = '', cursor } = c.req.query()
  const productId = rawProduct ? positiveId(rawProduct) : null
  if (rawProduct && productId === null) return bad(c, 'Produk tidak valid.')
  if (!INBOX_FILTERS.includes(rawFilter as InboxFilter)) return bad(c, 'Filter tidak dikenal.')
  return c.json(await database(c.env).feedbackInbox(productId, rawFilter as InboxFilter, q.slice(0, 100), cursor ?? null))
}
