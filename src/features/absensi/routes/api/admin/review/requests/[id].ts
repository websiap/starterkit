import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { REVIEW_NOTE_MAX, parseRequestDecision } from '@/features/review/contract'
import { database } from '@/server/db'

/** PUT /api/admin/review/requests/:id with `{ status, note, closing_id }`: approves or rejects a punch made outside the work area, once. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const decision = parseRequestDecision(await jsonInput(c))
  if (!decision) return c.json({ error: `Pilih setujui atau tolak. Penolakan wajib disertai alasan (maks. ${REVIEW_NOTE_MAX} karakter).` }, 400)
  return respond(c, await database(c.env).absensiDecideRequest(c.get('user').id, id, decision))
}
