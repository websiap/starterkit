import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** Joins the course; answers the course state. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const state = await database(c.env).lmsEnroll(c.get('user').id, id)
  return state ? c.json(state) : missing(c, 'Kursus')
}

/** Leaves the course (its completions are removed, notes kept); answers the course state. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const state = await database(c.env).lmsUnenroll(c.get('user').id, id)
  return state ? c.json(state) : missing(c, 'Kursus')
}
