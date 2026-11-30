import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseLesson } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing, slugTaken } from '@/features/lms/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const lesson = await database(c.env).lmsGetLesson(id)
  return lesson ? c.json(lesson) : missing(c, 'Pelajaran')
}

/** Answers `{ lesson, curriculum }`. An empty slug keeps the current one. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseLesson(await body(c))
  if (!input) return c.json({ error: MESSAGES.lesson }, 400)
  const saved = await database(c.env).lmsUpdateLesson(id, input)
  if (!saved) return missing(c, 'Pelajaran')
  return 'error' in saved ? slugTaken(c, 'pelajaran') : c.json(saved)
}

/** Answers the curriculum. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const curriculum = await database(c.env).lmsDeleteLesson(id)
  return curriculum ? c.json(curriculum) : missing(c, 'Pelajaran')
}
