import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAnswers } from '@/features/event/contract'
import { bad, idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** `{ answers }`: staff change an order's answers, hidden questions included. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const target = idParam(c, 'orderId')
  if (id === null || target === null) return invalidId(c)
  const body = await jsonInput(c)
  const answers = parseAnswers(body && typeof body === 'object' ? (body as { answers?: unknown }).answers : undefined)
  if (answers === null) return bad(c, 'Jawaban tidak valid.')
  const result = await database(c.env).eventEditAnswers(id, target, null, answers)
  return result === null ? staffOrderMissing(c) : typeof result === 'string' ? bad(c, result) : c.json({ saved: true })
}
