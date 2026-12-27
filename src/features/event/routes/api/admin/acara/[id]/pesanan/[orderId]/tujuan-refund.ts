import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { database } from '@/server/db'

/** Where the buyer wants the refund. Under /api/admin on purpose: Petugas never see it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  c.header('Cache-Control', 'no-store')
  const result = await database(c.env).eventRefundTarget(id, orderId)
  return result ? c.json(result) : staffOrderMissing(c)
}
