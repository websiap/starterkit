import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import type { UpdateBusinessInput } from '@/features/ulaslink/contract'

export const GET: Handler<Env> = async c => {
  const id = c.req.param('id')!
  const result = await database(c.env).ulaslinkGetBusiness(sessionToken(c), id)
  if (!result) return c.json({ error: 'Bisnis tidak ditemukan.' }, 404)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result)
}

export const PUT: Handler<Env> = async c => {
  const id = c.req.param('id')!
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).ulaslinkUpdateBusiness(sessionToken(c), id, input as unknown as UpdateBusinessInput)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result)
}

export const DELETE: Handler<Env> = async c => {
  const id = c.req.param('id')!
  const result = await database(c.env).ulaslinkDeleteBusiness(sessionToken(c), id)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result)
}
