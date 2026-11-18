import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { answerInput } from '../../../../../contract-schedule'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ body }` (TipTap JSON): my answer to the round; sending again edits it. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Putaran tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = answerInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimAnswerRound(userIdOf(c), id, input), 201)
}
