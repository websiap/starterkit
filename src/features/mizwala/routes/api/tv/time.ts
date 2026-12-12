import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// The server's clock, for the TV's clock guard (src/features/mizwala/tv/clock.ts). Public: it tells nothing private.
export const access = 'public'

export const GET: Handler<Env> = c => c.json({ now: Date.now() }, 200, { 'Cache-Control': 'no-store' })
