import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { CORRECTION_NOTE_MAX, parseNewCorrection } from '@/features/reports/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListReports(new URL(c.req.url).search))

/** Adds a row for a day the employee has none (a correction). Times are wall-clock in the app timezone. */
export const POST: Handler<Env> = async (c) => {
  const input = parseNewCorrection(await jsonInput(c))
  if (!input) return c.json({ error: `Pilih karyawan, isi waktu masuk (dan waktu pulang bila ada) yang valid, dan alasan koreksi (maks. ${CORRECTION_NOTE_MAX} karakter).` }, 400)
  return respond(c, await database(c.env).absensiCreateCorrection(c.get('user').id, input), 201)
}
