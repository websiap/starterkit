import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCommissionAdjust } from '@/features/shopkit/affiliate-contract'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Ubah Komisi: manual plus/minus adjustment on an affiliate's ledger (`affiliate.manage`). */
export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id) || id < 1) return invalidRequest(c)
  const parsed = parseCommissionAdjust(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitAdjustCommission(id, c.get('user').id, parsed.value)
  if ('ok' in result) return c.json(result)
  return c.json({ error: result.error }, result.status)
}
