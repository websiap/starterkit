import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// Public on purpose (everything under /api/auth is): only settings declared `public: true`.
export const GET: Handler<Env> = async c => c.json(await database(c.env).publicSettings())
