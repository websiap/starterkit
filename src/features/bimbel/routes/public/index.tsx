import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// Bimbel has no public landing page: the root leads to the app (which asks for a login).
export const GET: Handler<Env> = (c) => c.redirect('/app')
