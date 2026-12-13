import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** There is no public site: the address leads to the app (and from there to the login). */
export const GET: Handler<Env> = (c) => c.redirect('/app')
