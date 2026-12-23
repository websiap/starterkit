import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseAutoReply } from '@/features/sapabot/auto/contract'

export const GET: Handler<Env> = async c => c.json({ items: await database(c.env).sapabotListAutoReplies() })

export const POST: Handler<Env> = async (c) => {
  const parsed = parseAutoReply(await c.req.json().catch(() => null))
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).sapabotSaveAutoReply(null, parsed.input, c.get('user')?.id ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}
