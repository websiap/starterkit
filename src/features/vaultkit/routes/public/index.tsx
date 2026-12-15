import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// No public landing page: the vault is the whole app. /app sends a visitor without a session to the login.
export const GET: Handler<Env> = (c) => c.redirect('/app')
