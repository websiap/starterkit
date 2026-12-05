import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { idList } from '@/features/schoolpay/contract'
import { reply, userId, yearQuery } from '@/features/schoolpay/http'

/** `?tahun=`: copies the previous year's classes into that year, names and grades unchanged; `{ classIds }` (optional) copies only those. */
export const POST: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const input = await jsonInput(c)
  const all = input?.classIds === undefined
  const classIds = all ? null : idList(input.classIds, 200)
  if (!all && classIds === null) return c.json({ error: 'Daftar kelas tidak valid.' }, 400)
  return reply(c, await database(c.env).schoolpayClassCopy(userId(c), year, classIds))
}
