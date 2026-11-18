import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseRule } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Saves the recurring rule and regenerates the dates. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const rule = parseRule(await jsonInput(c))
  if (!rule) return bad(c, 'Aturan jadwal tidak lengkap atau tidak valid.')
  const result = await database(c.env).eventSaveSchedule(id, rule)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : eventMissing(c)
}
