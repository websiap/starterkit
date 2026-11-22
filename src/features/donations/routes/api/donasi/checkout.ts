import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput, sessionToken } from '@/features/auth/http'
import { deviceOf } from '@/features/donations/checkout'

// The public checkout (DESIGN §4.1). Guests may donate where the form allows it; a session only pre-fills the
// contact and satisfies a login-required form. The idempotency key comes from the browser and is kept across
// retries.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input donasi tidak valid.' }, 400)
  const token = sessionToken(c)
  const auth = token ? await database(c.env).authStatus(token) : null
  const result = await database(c.env).donationsCheckout(
    input,
    deviceOf(c.req.header('User-Agent') ?? '', clientKey(c)),
    auth?.user?.id ?? null,
  )
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
