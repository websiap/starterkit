import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCreateEvent } from '@/features/event/contract'
import { bad } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const input = parseCreateEvent(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  return c.json(await database(c.env).eventCreate(input), 201)
}
