import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseImport, type ImportReport } from '@/features/cf/contract'
import { checkToken, groupLegacy } from '@/features/cf/tokens'
import { database } from '@/server/db'

/**
 * Temporary (SPEC "Migration from the old apps"): rows of the old D1 table, sent by `bun run cf-import`. Rows sharing
 * a token become one token, marked as once stored in plain text. Running it again adds nothing.
 */
export const POST: Handler<Env> = async (c) => {
  const rows = parseImport(await jsonInput(c))
  if (typeof rows === 'string') return c.json({ error: rows }, 400)
  const report: ImportReport = []
  for (const { label, token } of groupLegacy(rows)) {
    const checked = await checkToken(c.env, token)
    if (!checked.ok) { report.push({ label, outcome: 'invalid', accounts: 0, message: checked.error }); continue }
    const result = await database(c.env).cfAddToken(label, checked, true)
    report.push(result.ok
      ? { label: result.token.label, outcome: 'added', accounts: result.token.accounts.length, message: null }
      : { label, outcome: result.status === 409 ? 'present' : 'none', accounts: 0, message: result.error })
  }
  return c.json(report)
}
