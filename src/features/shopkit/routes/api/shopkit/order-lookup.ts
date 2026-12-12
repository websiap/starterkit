import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: `/konfirmasi` finds an invoice link from the order number and the buyer's email or phone. Limited per visitor.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { number?: unknown; contact?: unknown } | null
  if (typeof body?.number !== 'string' || typeof body.contact !== 'string') return invalidRequest(c)
  const result = await database(c.env).shopkitFindOrderLink(body.number.slice(0, 40), body.contact.slice(0, 120), clientKey(c))
  return 'url' in result ? c.json(result) : c.json({ error: result.error }, result.status)
}
