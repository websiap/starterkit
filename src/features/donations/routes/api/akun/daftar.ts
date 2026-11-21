import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput, sessionCookie } from '@/features/auth/http'

// The public signup form (/daftar). Open only while `donations.signupOpen` is on.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsSignup(input, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  sessionCookie(c, result.token)
  return c.json({ success: true })
}
