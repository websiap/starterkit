import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The signed-in user's own delegated connections. Never another user's. `endpoint` is the address to give an AI app, or
// null while MCP is off, so the page can say which of the two it is without another request.
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [connections, meta] = await Promise.all([db.mcpListConnections(c.get('user').id), db.mcpMetadata()])
  return c.json({ connections, endpoint: meta?.resource ?? null })
}
