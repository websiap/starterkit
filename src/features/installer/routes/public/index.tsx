import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// `/`: the installer lives in /app (installing needs an account). The landing page replaces this.
export const GET: Handler<Env> = c => c.redirect('/app/pasang')
