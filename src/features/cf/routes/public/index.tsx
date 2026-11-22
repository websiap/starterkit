import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// Nothing is public: the home sends to the admin area, which sends a signed-out visitor to the login.
export const GET: Handler<Env> = (c) => c.redirect('/admin')
