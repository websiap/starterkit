import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { parseRefundPreview } from '@/features/shopkit/points-contract'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Preview how many points would be lost / become negative for the chosen refund amount or item (`order.refund` only; balance omitted without `point.view`). */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseRefundPreview(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const [result, access] = await Promise.all([
    database(c.env).shopkitRefundPreview(c.req.param('number') ?? '', parsed.value),
    accessOf(c),
  ])
  if (!result) return notFound(c, 'Pesanan')
  if ('errors' in result) return c.json(result, 422)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  if (can(access, 'point.view')) return c.json(result)
  const { currentBalance: _c, nextBalance: _n, ...warningOnly } = result
  return c.json(warningOnly)
}
