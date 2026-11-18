import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCategory } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCategory(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  return await database(c.env).eventSaveCategory(id, input) ? c.json({ saved: true }, 201) : eventMissing(c)
}
