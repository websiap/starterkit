import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound, poAnswer } from '@/features/shopkit/http'
import { parsePoAction, PO_CODE } from '@/features/shopkit/po'
import { database } from '@/server/db'

/** Terbitkan or Batalkan a period: `{ action: 'publish' }` or `{ action: 'cancel', reason }`. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!PO_CODE.test(code)) return notFound(c, 'Periode PO')
  const parsed = parsePoAction(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return poAnswer(c, await database(c.env).shopkitActPo(code, parsed.value))
}
