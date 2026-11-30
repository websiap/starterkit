import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseLesson } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing, slugTaken } from '@/features/lms/http'
import { database } from '@/server/db'

/** Adds a lesson at the end of the topic; answers `{ lesson, curriculum }`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseLesson(await body(c))
  if (!input) return c.json({ error: MESSAGES.lesson }, 400)
  const saved = await database(c.env).lmsCreateLesson(id, input)
  if (!saved) return missing(c, 'Topik')
  return 'error' in saved ? slugTaken(c, 'pelajaran') : c.json(saved, 201)
}
