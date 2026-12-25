import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { parseOvertimeCorrection } from '@/features/overtime/contract'
import { CORRECTION_NOTE_MAX } from '@/features/reports/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : respond(c, await database(c.env).absensiGetOvertime(id))
}

/** Corrects the times of a session (admin). The old and new times and the reason are kept in the audit trail. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const fields = parseOvertimeCorrection(await jsonInput(c))
  if (!fields) return c.json({ error: `Isi waktu mulai (dan waktu selesai bila ada) yang valid, dan alasan koreksi (maks. ${CORRECTION_NOTE_MAX} karakter).` }, 400)
  return respond(c, await database(c.env).absensiCorrectOvertime(c.get('user').id, id, fields))
}
