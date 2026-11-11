import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { reply } from '@/features/resto/http'

/** Starter admins only (folder guard, and checked again inside the Durable Object). */
export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  return reply(c, await database(c.env).restoCreateCompany(sessionToken(c), input), 201)
}
