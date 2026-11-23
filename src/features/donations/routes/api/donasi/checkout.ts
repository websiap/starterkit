import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput } from '@/features/auth/http'
import { deviceOf } from '@/features/donations/checkout'

// The public checkout (DESIGN §4.1). Donors give as guests. The idempotency key comes from the browser and is kept
// across retries.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input donasi tidak valid.' }, 400)
  const result = await database(c.env).donationsCheckout(
    input,
    deviceOf(c.req.header('User-Agent') ?? '', clientKey(c)),
  )
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
