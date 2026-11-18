import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { listChange } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

/** `{ name?, completeType?, index?, archived? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'List tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = listChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeList(userIdOf(c), id, change))
}
