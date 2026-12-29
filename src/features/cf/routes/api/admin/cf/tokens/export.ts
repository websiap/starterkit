import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { parseExport, type ExportTokensResult } from '@/features/cf/contract'
import { database } from '@/server/db'

/**
 * Re-encrypts stored tokens inside the Durable Object under the admin's passphrase (`cfm1:...`) for copy/paste TSV
 * export. Admin-only, and asks for that admin's password again; logs an audit entry in `cf_activity`.
 */
export const POST: Handler<Env> = async (c) => {
  const input = parseExport(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).cfExportTokens(sessionToken(c), input.password, input.passphrase)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ rows: result.rows } satisfies ExportTokensResult)
}
