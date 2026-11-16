import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import type { CreateBusinessInput } from '@/features/ulaslink/contract'

export const GET: Handler<Env> = async c => {
  const result = await database(c.env).ulaslinkListBusinesses(sessionToken(c))
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}

export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).ulaslinkCreateBusiness(sessionToken(c), input as unknown as CreateBusinessInput)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result, 201)
}
