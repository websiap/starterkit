import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { parseHoliday } from '@/features/holidays/contract'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListHolidays(new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const input = parseHoliday(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi tanggal yang valid dan nama hari libur (maks. 100 karakter).' }, 400)
  return respond(c, await database(c.env).absensiCreateHoliday(input), 201)
}
