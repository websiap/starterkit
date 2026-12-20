import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const body = await c.req.json().catch(() => ({}))
  const rawId = body && typeof body === 'object' ? (body as Record<string, unknown>).id : undefined
  const id = typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId > 0 ? rawId : undefined
  const result = await database(c.env).alurkerjaMarkNotificationsRead(user.id, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
