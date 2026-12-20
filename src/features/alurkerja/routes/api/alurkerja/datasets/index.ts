import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseDataSetInput } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const result = await database(c.env).alurkerjaListDataSets(user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const body = await c.req.json().catch(() => null)
  const parsed = parseDataSetInput(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).alurkerjaSaveDataSet(user.id, parsed.data)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data, 201)
}
