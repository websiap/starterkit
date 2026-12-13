import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseLinkInput } from '@/features/pintaslink/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async c => c.json(await database(c.env).pintaslinkList(new URL(c.req.url).search))

export const POST: Handler<Env> = async c => {
  const input = parseLinkInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const result = await database(c.env).pintaslinkCreate(input.value, new URL(c.req.url).host)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result.link, 201)
}
