import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** `{ canEdit?, personId? }`. An admin changes any account; a member only their own `personId`. */
export const PATCH: Handler<Env> = async (c) => {
  const raw = c.req.param('userId')
  if (!raw || !/^[1-9]\d{0,15}$/.test(raw)) return c.json({ error: 'ID tidak valid.' }, 400)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data akses tidak valid.' }, 400)
  return respond(c, await database(c.env).silsilahSetAccess(actorOf(c), Number(raw), input))
}
