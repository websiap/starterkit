import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// The site is the app: `/` leads to Beranda (or to login, setup).
export const GET: Handler<Env> = c => c.redirect('/app')
