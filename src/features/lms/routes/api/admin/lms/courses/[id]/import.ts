import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseImport } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** Lessons pasted from a spreadsheet (`{ topics: [{ title, lessons: [...] }] }`), in one write; answers the curriculum. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const topics = parseImport(await body(c))
  if (!topics) return c.json({ error: MESSAGES.import }, 400)
  const curriculum = await database(c.env).lmsImportLessons(id, topics)
  return curriculum ? c.json(curriculum, 201) : missing(c, 'Kursus')
}
