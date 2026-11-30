import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTopicTitle } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** Adds a topic at the end; answers the curriculum. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const title = parseTopicTitle(await body(c))
  if (title === null) return c.json({ error: MESSAGES.topic }, 400)
  const curriculum = await database(c.env).lmsCreateTopic(id, title)
  return curriculum ? c.json(curriculum, 201) : missing(c, 'Kursus')
}
