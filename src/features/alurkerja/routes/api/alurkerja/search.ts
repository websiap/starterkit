import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const q = c.req.query('q') ?? ''
  const result = await database(c.env).alurkerjaGlobalSearch(user.id, q)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
