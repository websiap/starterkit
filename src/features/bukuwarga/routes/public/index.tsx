import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// No landing page: officers sign in, residents open the link shared in their group.
export const GET: Handler<Env> = (c) => c.redirect('/app')
