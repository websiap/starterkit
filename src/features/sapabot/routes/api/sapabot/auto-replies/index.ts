import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseAutoReply } from '@/features/sapabot/auto/contract'
import { getNichePack } from '@/features/sapabot/niches'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const items = await db.sapabotListAutoReplies()
  // An empty page offers an example for this kind of business.
  return c.json({ items, exampleFor: items.length > 0 ? null : getNichePack((await db.sapabotAgentBehavior()).niche).label })
}

export const POST: Handler<Env> = async (c) => {
  const parsed = parseAutoReply(await c.req.json().catch(() => null))
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).sapabotSaveAutoReply(null, parsed.input, c.get('user')?.id ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}
