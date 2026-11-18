import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { postChange } from '../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Pengumuman tidak ditemukan.' }

export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimPost(userIdOf(c), id))
}

/** `{ title?, body?, close?, recipientIds?, secret?, closed?, archived? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = postChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangePost(userIdOf(c), id, change))
}
