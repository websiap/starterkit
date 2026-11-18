import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { bad, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const questionId = idParam(c, 'questionId')
  if (id === null || questionId === null) return invalidId(c)
  const copy = await database(c.env).eventDuplicateQuestion(id, questionId)
  return copy === null ? c.json({ error: 'Pertanyaan tidak ditemukan.' }, 404) : typeof copy === 'string' ? bad(c, copy) : c.json(copy, 201)
}
