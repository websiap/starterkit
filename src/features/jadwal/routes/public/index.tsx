import type { Handler } from 'hono'
import type { Env } from '@/server/types'

export const publicSettings = false

// Only admins use the app, and teachers open the public link (SPEC 12), so `/` has nothing of its own to show.
export const GET: Handler<Env> = c => c.redirect('/app')
