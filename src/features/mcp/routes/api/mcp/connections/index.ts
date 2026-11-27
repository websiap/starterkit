import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The signed-in user's own delegated connections. Never another user's.
export const GET: Handler<Env> = async c => c.json({ connections: await database(c.env).mcpListConnections(c.get('user').id) })
