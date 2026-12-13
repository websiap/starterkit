import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { getNichePack } from '@/features/sapabot/niches'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [items, behavior] = await Promise.all([
    db.sapabotListLeads({ q: c.req.query('q'), status: c.req.query('status') }),
    db.sapabotAgentBehavior(),
  ])
  return c.json({ items, niche: getNichePack(behavior.niche) })
}
