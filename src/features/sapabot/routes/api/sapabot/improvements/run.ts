import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { runFlywheel } from '@/features/sapabot/automation/flywheel'

export const POST: Handler<Env> = async (c) => {
  const result = await runFlywheel(c.env)
  return c.json(result)
}
