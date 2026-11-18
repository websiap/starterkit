import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { cardChange } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Tugas tidak ditemukan.' }

export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimCard(userIdOf(c), id))
}

/** Any of `{ name, description, startAt, dueAt, workload, cover, labelIds, memberIds, secret, archived }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = cardChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeCard(userIdOf(c), id, change))
}
