import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { parseApplication } from '@/features/shopkit/reseller-signup'
import { database } from '@/server/db'

// Public: Pendaftaran Reseller, for the signed-in customer (the Durable Object checks the session).
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  const parsed = parseApplication(await jsonInput(c), (await db.shopkitResellerForm()).questions)
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitApplyReseller(await customerHash(c), parsed.value, new URL(c.req.url).origin)
  if ('ok' in result) { mailDeliverSoon(c); return c.json(result, 201) }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
