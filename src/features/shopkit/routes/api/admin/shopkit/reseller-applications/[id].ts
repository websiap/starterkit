import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { parseDecision } from '@/features/shopkit/reseller-signup'
import { database } from '@/server/db'

/** Setujui (`{ action: 'approve', groupId }`) or Tolak (`{ action: 'reject', reason }`) a waiting application. */
export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return notFound(c, 'Pendaftaran')
  const parsed = parseDecision(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitDecideReseller(c.get('user').id, id, parsed.value, new URL(c.req.url).origin)
  if (!result) return notFound(c, 'Pendaftaran')
  if ('errors' in result) return c.json(result, 422)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  mailDeliverSoon(c)
  return c.json(result)
}
