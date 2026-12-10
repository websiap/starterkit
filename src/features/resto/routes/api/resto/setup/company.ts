import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { reply } from '@/features/resto/http'

/** Body `{ name }`: the wizard's business step. Starter administrators only (checked inside the Durable Object); 201 when created, 200 when the caller already administers a company of that name. */
export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoStartCompany(sessionToken(c), input)
  return reply(c, result, 'error' in result || !result.created ? 200 : 201)
}
