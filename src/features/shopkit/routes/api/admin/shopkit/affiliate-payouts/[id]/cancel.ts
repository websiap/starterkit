import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parsePayoutCancel } from '@/features/shopkit/affiliate-contract'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Pencairan (`affiliate.payout`): Batalkan Pencairan with required reason. */
export const POST: Handler<Env> = async (c) => {
  const id = Number.parseInt(c.req.param('id') ?? '', 10)
  if (!Number.isInteger(id) || id < 1) return invalidRequest(c)
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const parsed = parsePayoutCancel(body)
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const res = await database(c.env).shopkitCancelPayout(c.get('user').id, id, parsed.value.reason)
  if ('errors' in res) return c.json(res, 422)
  if ('error' in res) return c.json({ error: res.error }, res.status)
  return c.json(res)
}
