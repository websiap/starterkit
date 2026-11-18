import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { eventInput, rangeOf } from '../../../../contract-schedule'
import { answer, invalid, userIdOf } from '../../../../http'

/** Jadwal Saya: my event occurrences across rooms in `?from=&to=` (ms). */
export const GET: Handler<Env> = async c => {
  const range = rangeOf(c.req.query('from'), c.req.query('to'))
  if ('error' in range) return answer(c, range)
  return answer(c, await database(c.env).ruangtimEvents(userIdOf(c), null, range.from, range.to))
}

/** `{ roomId, title, startsAt, endsAt?, allDay?, repeat?, participantIds?, reminderMinutes?, notes?, location?, secret? }`. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = eventInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreateEvent(userIdOf(c), input), 201)
}
