import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { recurrenceInput } from '../../../../../contract-schedule'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

const missing = { error: 'Tugas tidak ditemukan.' }

/** Ulangi: `{ listId, rule }` sets or replaces the card's repeat rule. Answers the rule with its next run. */
export const PUT: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = recurrenceInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimSetRecurrence(userIdOf(c), id, input))
}

/** Stops the repetition (cards made so far stay). */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimStopRecurrence(userIdOf(c), id))
}
