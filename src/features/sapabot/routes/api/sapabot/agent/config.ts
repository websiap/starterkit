import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { ALL_TOOL_NAMES } from '@/features/sapabot/agent/tools'

export const GET: Handler<Env> = async (c) => {
  const behavior = await database(c.env).sapabotAgentBehavior()
  return c.json({ behavior, allTools: ALL_TOOL_NAMES })
}
