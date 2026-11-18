import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's registration questions, order questions first. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const questions = await database(c.env).eventQuestions(id)
  return questions ? c.json(questions) : eventMissing(c)
}
