import { getCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { privateHeaders } from '@/features/donations/files'
import { INVOICE_COOKIE } from '@/features/donations/invoice'

// The invoice page's data (DESIGN §6): the exchanged cookie, the donor's own session or an assigned member of
// staff opens it; anyone else finds nothing. Private headers: never cached, never indexed, never leaked.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const auth = await database(c.env).authStatus(sessionToken(c))
  const view = await database(c.env).donationsInvoiceView(
    c.req.param('invoice')!, getCookie(c, INVOICE_COOKIE) ?? null, auth?.user?.id ?? null)
  if ('error' in view) return c.json({ error: view.error }, view.status)
  return c.json({ view }, 200, privateHeaders)
}
