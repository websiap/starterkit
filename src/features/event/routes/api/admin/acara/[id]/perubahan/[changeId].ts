import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** Those buyers, to message one by one on WhatsApp. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const changeId = idParam(c, 'changeId')
  if (id === null || changeId === null) return invalidId(c)
  const contacts = await database(c.env).eventChangeContacts(id, changeId)
  return contacts ? c.json(contacts) : c.json({ error: 'Perubahan jadwal tidak ditemukan.' }, 404)
}
