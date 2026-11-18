import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { COMM_LIMITS } from '../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Pesan tidak ditemukan.' }

/** `{ text }`: edits my message. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const text = (await jsonInput(c))?.text
  if (typeof text !== 'string' || !text.trim() || text.trim().length > COMM_LIMITS.message) return invalid(c, `Pesan wajib diisi, paling banyak ${COMM_LIMITS.message} karakter.`)
  return answer(c, await database(c.env).ruangtimChangeMessage(userIdOf(c), id, text.trim()))
}

/** Deletes my message (it shows as "Pesan dihapus"). */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimChangeMessage(userIdOf(c), id, null))
}
