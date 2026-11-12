import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'

/**
 * Opened by the browser itself (a link click), so the download streams to disk. Errors before the
 * first byte are JSON; the ticket from POST /api/admin/backup/ticket stands in for the password.
 */
export const GET: Handler<Env> = async c => {
  const result = await database(c.env).startBackup(sessionToken(c), c.req.query('ticket') ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return new Response(result.stream, {
    headers: {
      'Content-Type': 'application/sql; charset=utf-8',
      'Content-Disposition': `attachment; filename="${result.fileName}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
