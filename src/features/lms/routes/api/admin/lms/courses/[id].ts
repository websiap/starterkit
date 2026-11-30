import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCourse } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing, slugTaken } from '@/features/lms/http'
import { database } from '@/server/db'

/** The course with its curriculum (lessons without their content). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const curriculum = await database(c.env).lmsCurriculum(id)
  return curriculum ? c.json(curriculum) : missing(c, 'Kursus')
}

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCourse(await body(c))
  if (!input) return c.json({ error: MESSAGES.course }, 400)
  const course = await database(c.env).lmsUpdateCourse(id, input)
  if (!course) return missing(c, 'Kursus')
  return 'error' in course ? slugTaken(c, 'kursus') : c.json(course)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return await database(c.env).lmsDeleteCourse(id) ? c.json({ deleted: true }) : missing(c, 'Kursus')
}
