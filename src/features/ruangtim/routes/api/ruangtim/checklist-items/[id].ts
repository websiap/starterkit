import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { itemChange } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Item ceklis tidak ditemukan.' }

/** `{ name?, completed?, startAt?, dueAt?, memberIds?, checklistId?, index? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = itemChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeItem(userIdOf(c), id, change))
}

export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimDeleteItem(userIdOf(c), id))
}
