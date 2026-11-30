import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** The signed-in member's enrollment and completed lessons in a published course. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const state = await database(c.env).lmsCourseState(c.get('user').id, id)
  return state ? c.json(state) : missing(c, 'Kursus')
}
