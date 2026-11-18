import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { TASK_LIMITS } from '../../../../contract-tasks'
import { parseRich } from '../../../../richtext'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Komentar tidak ditemukan.' }

/** `{ content }`: edits my comment. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  const content = parseRich(body?.content, TASK_LIMITS.comment)
  if (!content?.doc) return invalid(c, `Komentar wajib diisi, paling banyak ${TASK_LIMITS.comment} karakter.`)
  return answer(c, await database(c.env).ruangtimChangeComment(userIdOf(c), id, content))
}

/** Deletes the comment with its replies. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimChangeComment(userIdOf(c), id, null))
}
