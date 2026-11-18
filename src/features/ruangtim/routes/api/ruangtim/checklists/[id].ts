import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checklistChange } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Ceklis tidak ditemukan.' }

/** `{ name?, index? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = checklistChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeChecklist(userIdOf(c), id, change))
}

export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimChangeChecklist(userIdOf(c), id, null))
}
