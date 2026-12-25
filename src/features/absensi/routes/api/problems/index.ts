import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { REVIEW_NOTE_MAX, parseProblem } from '@/features/review/contract'
import { database } from '@/server/db'

/** POST /api/problems: an employee tells the admin that a punch did not work or was forgotten. */
export const POST: Handler<Env> = async (c) => {
  const input = parseProblem(await jsonInput(c))
  if (!input) return c.json({ error: `Pilih masalahnya dan isi waktunya bila lupa absen. Keterangan maks. ${REVIEW_NOTE_MAX} karakter, dan wajib untuk "Masalah lain".` }, 400)
  return respond(c, await database(c.env).absensiCreateProblem(c.get('user').id, input), 201)
}
