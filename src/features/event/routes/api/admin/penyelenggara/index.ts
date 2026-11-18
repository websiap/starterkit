import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseOrganizerDesign } from '@/features/event/contract'
import { bad } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** The organizer page's look (logo and cover keys, accent, past events). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).eventOrganizerDesign())

/** `{ accent, show_past }`; images have their own routes. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseOrganizerDesign(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  return c.json(await database(c.env).eventSaveOrganizerDesign(input))
}
