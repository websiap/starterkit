import { setCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput } from '@/features/auth/http'
import { COOKIE_TTL, INVOICE_COOKIE } from '@/features/donations/invoice'

// The capability exchange (DESIGN §6): the invoice page reads the token from its URL fragment — which browsers
// never send to a server, so it cannot leak through a referrer or an access log — and posts it here. A valid,
// unrevoked, unexpired token installs the invoice-scoped cookie; the page then removes the fragment.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const token = input?.token
  const result = await database(c.env).donationsExchangeInvoiceCapability(token, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  // The cookie lives at most as long as the capability itself.
  const remaining = result.expiresAt === null ? COOKIE_TTL : Math.min(COOKIE_TTL, result.expiresAt - Date.now())
  setCookie(c, INVOICE_COOKIE, String(token), {
    httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/',
    maxAge: Math.max(60, Math.floor(remaining / 1000)),
  })
  return c.json(result, 200, { 'Cache-Control': 'private, no-store' })
}
