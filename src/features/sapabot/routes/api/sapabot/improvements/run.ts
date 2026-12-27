import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { runByHand } from '@/features/sapabot/automation/by-hand'
import { runFlywheel } from '@/features/sapabot/automation/flywheel'

export const POST: Handler<Env> = (c) => runByHand(c, 'improvement', () => runFlywheel(c.env), result => result.created)
