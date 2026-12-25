import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { REVIEW_NOTE_MAX, parseProblemDecision } from '@/features/review/contract'
import { database } from '@/server/db'

/** PUT /api/admin/review/problems/:id with `{ status: 'resolved' | 'dismissed', note }`. The correction itself is made on the attendance. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const decision = parseProblemDecision(await jsonInput(c))
  if (!decision) return c.json({ error: `Isi alasan menutup laporan ini tanpa koreksi (maks. ${REVIEW_NOTE_MAX} karakter).` }, 400)
  return respond(c, await database(c.env).absensiDecideProblem(c.get('user').id, id, decision))
}
