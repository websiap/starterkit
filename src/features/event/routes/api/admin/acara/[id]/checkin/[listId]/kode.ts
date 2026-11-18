import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** A new access code for the list's link; staff signed in with the old one must enter the new one. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const listId = idParam(c, 'listId')
  if (id === null || listId === null) return invalidId(c)
  const result = await database(c.env).eventResetCheckinCode(id, listId)
  return result ? c.json(result) : c.json({ error: 'Daftar check-in tidak ditemukan.' }, 404)
}
