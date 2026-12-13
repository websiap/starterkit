import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parsePassphrase, type ExportTokensResult } from '@/features/cf/contract'
import { database } from '@/server/db'

/**
 * Re-encrypts stored tokens inside the Durable Object under the admin's passphrase (`cfm1:...`) for copy/paste TSV
 * export. Admin-only; logs an audit entry in `cf_activity`.
 */
export const POST: Handler<Env> = async (c) => {
  const input = parsePassphrase(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const rows = await database(c.env).cfExportTokens(input.passphrase)
  return c.json({ rows } satisfies ExportTokensResult)
}
