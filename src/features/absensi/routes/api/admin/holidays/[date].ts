import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isIsoDate } from '@/features/common/contract'
import { respond } from '@/features/common/http'
import { parseHolidayName } from '@/features/holidays/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const invalidDate = (c: Parameters<Handler<Env>>[0]) => c.json({ error: 'Tanggal tidak valid.' }, 400)

export const PUT: Handler<Env> = async (c) => {
  const date = c.req.param('date')
  if (!isIsoDate(date)) return invalidDate(c)
  const name = parseHolidayName(await jsonInput(c))
  if (!name) return c.json({ error: 'Isi nama hari libur (maks. 100 karakter).' }, 400)
  return respond(c, await database(c.env).absensiRenameHoliday(date, name))
}

export const DELETE: Handler<Env> = async (c) => {
  const date = c.req.param('date')
  return isIsoDate(date) ? respond(c, await database(c.env).absensiDeleteHoliday(date)) : invalidDate(c)
}
