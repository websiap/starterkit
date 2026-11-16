import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = await jsonInput(c)
  return input ? respond(c, await database(c.env).absensiUpdateEmployee(id, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
