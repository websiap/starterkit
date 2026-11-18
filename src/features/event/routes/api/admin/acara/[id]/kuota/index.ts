import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCapacityGroup } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCapacityGroup(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventSaveCapacityGroup(id, input)
  return result === null ? eventMissing(c) : typeof result === 'string' ? bad(c, result) : c.json({ saved: true }, 201)
}
