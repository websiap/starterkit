import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { analyzePendingConversations } from '@/features/sapabot/automation/insights'

export const POST: Handler<Env> = async (c) => {
  const result = await analyzePendingConversations(c.env, { limit: 10 })
  return c.json(result)
}
