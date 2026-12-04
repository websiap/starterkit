import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/schoolpay/http'

/** `{ records: [{ nis, typeName, categoryName, startMonth, endMonth, reducedTariff, basis?, note? }] }` → the issues per cell, saving nothing. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayScholarshipImportPreview(userId(c), input.records))
}
