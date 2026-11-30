import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseNote } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing, notEnrolled } from '@/features/lms/http'
import { database } from '@/server/db'

/** The member's own note on a lesson (`{ note, updated_at }`). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const note = await database(c.env).lmsGetNote(c.get('user').id, id)
  if (note === 'not-enrolled') return notEnrolled(c)
  return note ? c.json(note) : missing(c, 'Pelajaran')
}

/** `{ note }`; an empty note removes it. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const text = parseNote(await body(c))
  if (text === null) return c.json({ error: MESSAGES.note }, 400)
  const note = await database(c.env).lmsSaveNote(c.get('user').id, id, text)
  if (note === 'not-enrolled') return notEnrolled(c)
  return note ? c.json(note) : missing(c, 'Pelajaran')
}
