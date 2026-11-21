import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// Sends the verification for review.
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsSubmitVerification(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ verification: result })
}
