import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCourse } from '@/features/lms/contract'
import { MESSAGES, body, slugTaken } from '@/features/lms/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).lmsListCourses(true))

export const POST: Handler<Env> = async (c) => {
  const input = parseCourse(await body(c))
  if (!input) return c.json({ error: MESSAGES.course }, 400)
  const course = await database(c.env).lmsCreateCourse(input)
  return 'error' in course ? slugTaken(c, 'kursus') : c.json(course, 201)
}
