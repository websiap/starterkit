import type { Handler } from 'hono'
import type { Env } from '@/server/types'

// "/masuk" is the address people type (and the seed script and the prototypes print); the login lives at /app.
export const GET: Handler<Env> = (c) => c.redirect('/app', 302)
