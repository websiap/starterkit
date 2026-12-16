import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { t } from '@/locale'

export const GET: Handler<Env> = async c => {
  const result = await database(c.env).listUsers(sessionToken(c), new URL(c.req.url).search)
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}
export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: t('Input tidak valid.') }, 400)
  const result = await database(c.env).createUser(sessionToken(c), input)
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result, 201)
}
