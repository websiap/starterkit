import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'

/** Until when this login session may open terminals without typing the password again. */
export const GET: Handler<Env> = async c => c.json(await database(c.env).serversReauth(sessionToken(c)))

/** Confirms the password: this login session may open terminals for the next 10 minutes. */
export const POST: Handler<Env> = async c => {
  const result = await database(c.env).serversConfirmPassword(sessionToken(c), (await jsonInput(c))?.password)
  return 'error' in result ? c.json({ error: result.error }, result.status as 400) : c.json(result)
}
