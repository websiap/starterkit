import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { stageInput } from '@/features/donations/contract'

// The five follow-up stages (DESIGN §5). Reading is staff work; editing a stage is an administrator's.
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsFollowupStages(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ stages: result })
}
