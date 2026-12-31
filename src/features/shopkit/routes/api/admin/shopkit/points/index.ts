import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Apps > Poin Loyalitas: settings, running period, and paced count-job progress (works while off). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitPointSettings())

/** Save point settings and optionally start the paced count job. */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await database(c.env).shopkitSavePointSettings(c.get('user').id, body, new URL(c.req.url).origin)
  if ('errors' in result) return c.json(result, 422)
  if ('status' in result) return c.json(result, result.status)
  return c.json(result)
}
