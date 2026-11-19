import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const refund = c.req.param('refundId')
  if (id === null || !refund || !/^[1-9]\d{0,15}$/.test(refund)) return invalidId(c)
  return reply(c, await database(c.env).purchasesDeleteRefund(id, Number(refund)))
}
