import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTopicTitle } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const title = parseTopicTitle(await body(c))
  if (title === null) return c.json({ error: MESSAGES.topic }, 400)
  const curriculum = await database(c.env).lmsRenameTopic(id, title)
  return curriculum ? c.json(curriculum) : missing(c, 'Topik')
}

/** Deletes the topic and its lessons; answers the curriculum. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const curriculum = await database(c.env).lmsDeleteTopic(id)
  return curriculum ? c.json(curriculum) : missing(c, 'Topik')
}
