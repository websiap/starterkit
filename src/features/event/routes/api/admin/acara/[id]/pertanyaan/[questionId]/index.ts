import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseQuestion } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = { error: 'Pertanyaan tidak ditemukan.' }

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const questionId = idParam(c, 'questionId')
  if (id === null || questionId === null) return invalidId(c)
  const input = parseQuestion(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventSaveQuestion(id, input, questionId)
  return result === null ? c.json(missing, 404) : typeof result === 'string' ? bad(c, result) : c.json(result)
}

/** Deletes the question with its follow-ups and their answers. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const questionId = idParam(c, 'questionId')
  if (id === null || questionId === null) return invalidId(c)
  return await database(c.env).eventDeleteQuestion(id, questionId) ? c.json({ deleted: true }) : c.json(missing, 404)
}
