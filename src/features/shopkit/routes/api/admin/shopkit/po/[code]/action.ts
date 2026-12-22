import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon, notFound, poAnswer, staffNotify } from '@/features/shopkit/http'
import { parsePoAction, PO_CODE } from '@/features/shopkit/po'
import { database } from '@/server/db'

/** Terbitkan, Buka pembayaran, Batalkan (a period or one product), or Selesai: po.ts `PoAction`, with `sendEmail`. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!PO_CODE.test(code)) return notFound(c, 'Periode PO')
  const body = await jsonInput(c)
  const parsed = parsePoAction(body)
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitActPo(c.get('user').id, code, parsed.value, staffNotify(c, body))
  if (!('error' in result) && !('errors' in result)) mailDeliverSoon(c)
  return poAnswer(c, result)
}
