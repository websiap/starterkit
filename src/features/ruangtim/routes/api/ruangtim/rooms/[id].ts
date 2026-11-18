import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { roomChange } from '../../../../contract-tasks'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Ruang tidak ditemukan.' }

export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimGetRoom(userIdOf(c), id))
}

/** Room settings: `{ name?, description?, color?, features?, defaultTab?, archived? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = roomChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeRoom(userIdOf(c), id, change))
}
