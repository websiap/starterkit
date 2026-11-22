import { getCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput, sessionToken } from '@/features/auth/http'
import { INVOICE_COOKIE } from '@/features/donations/invoice'

// The donor's "sudah transfer" report (DESIGN §4.6): evidence for the CS member who will confirm the donation by
// hand. It never settles anything — only the settlement function changes a donation's payment status.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const auth = await database(c.env).authStatus(sessionToken(c))
  const result = await database(c.env).donationsReportTransfer(
    c.req.param('invoice')!, getCookie(c, INVOICE_COOKIE) ?? null, auth?.user?.id ?? null, input, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 200, { 'Cache-Control': 'private, no-store' })
}
