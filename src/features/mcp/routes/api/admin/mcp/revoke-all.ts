import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'

// Admin: ends every connection of every user. Works while MCP is switched off.
export const POST: Handler<Env> = async c => {
  const result = await database(c.env).mcpRevokeAll(sessionToken(c))
  return 'error' in result ? c.json({ error: result.error }, result.status as ContentfulStatusCode) : c.json(result)
}
