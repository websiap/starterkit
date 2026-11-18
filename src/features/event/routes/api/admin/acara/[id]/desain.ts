import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDesign } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { removeUnused } from '@/features/event/media'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** The event page's look: accent, layout, sections, FAQ, and the gallery's order. Images dropped from it are deleted. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseDesign(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventSaveDesign(id, input)
  if (result === null) return eventMissing(c)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  await removeUnused(c, result.removed)
  return c.json({ saved: true })
}
