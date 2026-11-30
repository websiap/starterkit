import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDone } from '@/features/lms/contract'
import { body, idParam, invalidId, missing, notEnrolled } from '@/features/lms/http'
import { database } from '@/server/db'

/** `{ done }`; answers the course state. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const done = parseDone(await body(c))
  if (done === null) return c.json({ error: 'Isi done dengan true atau false.' }, 400)
  const state = await database(c.env).lmsSetCompletion(c.get('user').id, id, done)
  if (state === 'not-enrolled') return notEnrolled(c)
  return state ? c.json(state) : missing(c, 'Pelajaran')
}
