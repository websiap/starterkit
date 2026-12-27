import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { runByHand } from '@/features/sapabot/automation/by-hand'
import { analyzePendingConversations } from '@/features/sapabot/automation/insights'

export const POST: Handler<Env> = (c) => runByHand(c, 'analysis', () => analyzePendingConversations(c.env, { limit: 10 }), result => result.analyzed)
