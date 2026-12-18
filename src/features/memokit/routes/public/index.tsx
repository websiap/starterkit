import type { Handler } from 'hono'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = c => c.redirect('/app')
