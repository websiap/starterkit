import { setCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_COOKIE } from '@/features/donations/invoice'

// Revokes every live capability of a donation (DESIGN §6: a shared link is a private-data disclosure and can be
// taken back). The donor's own session or the staff do this; the capability holder cannot revoke, and the owner's
// own access survives. The caller's cookie dies with the link.
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsRevokeInvoiceCapability(c.get('user').id, c.req.param('invoice')!)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  setCookie(c, INVOICE_COOKIE, '', {
    httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: 0,
  })
  return c.json(result)
}
