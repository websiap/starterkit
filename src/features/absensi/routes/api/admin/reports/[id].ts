import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { CORRECTION_NOTE_MAX, parseCorrection, parseReason } from '@/features/reports/contract'
import { isFailure } from '@/features/common/contract'
import { emptyPhotoTrash } from '@/features/files/server'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : respond(c, await database(c.env).absensiGetReport(id))
}

/** Corrects the times of a row (admin). The old and new times and the reason are kept in the audit trail. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const fields = parseCorrection(await jsonInput(c))
  if (!fields) return c.json({ error: `Isi waktu masuk (dan waktu pulang bila ada) yang valid, dan alasan koreksi (maks. ${CORRECTION_NOTE_MAX} karakter).` }, 400)
  const result = await database(c.env).absensiUpdateCorrection(c.get('user').id, id, fields)
  if (!isFailure(result) && fields.check_out === null) await emptyPhotoTrash(c.env) // the dropped check-out selfie
  return respond(c, result)
}

/** Deletes a row an admin had added (not an employee's own attendance), with `{ note }` as the reason. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const note = parseReason((await jsonInput(c))?.note)
  if (!note) return c.json({ error: `Isi alasan penghapusan (maks. ${CORRECTION_NOTE_MAX} karakter).` }, 400)
  return respond(c, await database(c.env).absensiDeleteManual(c.get('user').id, id, note))
}
