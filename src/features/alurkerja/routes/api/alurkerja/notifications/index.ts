import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const result = await database(c.env).alurkerjaListNotifications(user.id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
