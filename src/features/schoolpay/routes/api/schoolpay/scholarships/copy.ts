import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=`: the previous year's scholarships that can be copied into that year. */
export const GET: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  return reply(c, await database(c.env).schoolpayScholarshipCopyPreview(userId(c), year))
}

/** `?tahun=` and `{ items: [{ sourceId, reducedTariff? }] }` (optional; none: all, unchanged): copies those scholarships into that year. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await jsonInput(c)
  return reply(c, await database(c.env).schoolpayScholarshipCopy(userId(c), year, input?.items))
}
