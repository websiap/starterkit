import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { orderAnswer, originOf } from '@/features/kios/http'
import { readTransferReport } from '@/features/kios/order'

// Public: "Sudah Transfer" on the order page (SPEC 9). The order's secret stands in for a session.
export const access = 'public'

/** `{ secret, sender, bank }` → the order. A wrong number or secret answers 404. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const secret = typeof input?.secret === 'string' ? input.secret : ''
  const report = readTransferReport(input)
  if (!report.ok) return c.json({ error: report.error }, 422)
  return orderAnswer(c, await database(c.env).kiosReportTransfer(c.req.param('number') ?? '', secret, report.value, clientKey(c), originOf(c)))
}
