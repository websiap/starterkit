import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { labelInput } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Label tidak ditemukan.' }

/** `{ name, color }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = labelInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimChangeLabel(userIdOf(c), id, input))
}

/** Deletes the label; cards lose it. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimChangeLabel(userIdOf(c), id, null))
}
