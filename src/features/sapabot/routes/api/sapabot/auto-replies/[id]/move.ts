import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { NOT_FOUND_MESSAGE, parseId } from '@/features/sapabot/auto/contract'

export const POST: Handler<Env> = async (c) => {
  const id = parseId(c.req.param('id'))
  if (id === null) return c.json({ error: NOT_FOUND_MESSAGE }, 404)
  const body = await c.req.json<{ direction?: unknown } | null>().catch(() => null)
  if (body?.direction !== 'up' && body?.direction !== 'down') return c.json({ error: 'Arah pindah tidak valid.' }, 400)
  const result = await database(c.env).sapabotMoveAutoReply(id, body.direction)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
