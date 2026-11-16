import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).absensiListEmployees(new URL(c.req.url).search))
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  return input ? respond(c, await database(c.env).absensiCreateEmployee(sessionToken(c), input), 201) : c.json({ error: 'Input tidak valid.' }, 400)
}
