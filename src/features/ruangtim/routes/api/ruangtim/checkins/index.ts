import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checkinInput } from '../../../../contract-schedule'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ roomId, question, days, time, recipientIds?, secret? }` (days: Monday 0 … Sunday 6; time `HH:MM`). */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = checkinInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateCheckin(userIdOf(c), input), 201)
}
