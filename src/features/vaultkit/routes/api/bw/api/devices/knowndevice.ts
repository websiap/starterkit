import type { Context } from 'hono'
import type { Env } from '@/server/types'

// Devices are not tracked yet: every device is new.
export const GET = (c: Context<Env>) => c.json(false)
