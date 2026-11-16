import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'

export const GET: Handler<Env> = async c => {
  const result = await database(c.env).ulaslinkListOwners(sessionToken(c))
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result.owners)
}

export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const origin = new URL(c.req.url).origin
  const result = await database(c.env).ulaslinkOwnerAction(sessionToken(c), origin, input)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result, 'owner' in result ? 201 : 200)
}
