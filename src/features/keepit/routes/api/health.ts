import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// The app asks this to tell whether the server can be reached, before and after sign-in.
export const access = 'public'

export const GET: Handler<Env> = c => c.json({ status: 'ok', message: 'Keepit is running' })
