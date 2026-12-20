import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const res = await database(c.env).alurkerjaListDirectory(c.get('user').id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
