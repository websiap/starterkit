import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../contract'
import { checkinChange } from '../../../../contract-schedule'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Pertanyaan tidak ditemukan.' }

/** The check-in with its latest rounds; `?before=<round id>` for older ones. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimCheckin(userIdOf(c), id, positiveId(c.req.query('before'))))
}

/** `{ question?, days?, time?, recipientIds?, secret?, paused?, archived? }`. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = checkinChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeCheckin(userIdOf(c), id, change))
}
