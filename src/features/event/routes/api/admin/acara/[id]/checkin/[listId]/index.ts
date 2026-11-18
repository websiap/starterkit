import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'
import { saveList } from '../index'

export const PUT: Handler<Env> = (c) => {
  const listId = idParam(c, 'listId')
  return listId === null ? invalidId(c) : saveList(c, listId)
}

/** Deletes the list and its check-ins (not the last list of the event). */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const listId = idParam(c, 'listId')
  if (id === null || listId === null) return invalidId(c)
  const result = await database(c.env).eventDeleteCheckinList(id, listId)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ deleted: true }) : c.json({ error: 'Daftar check-in tidak ditemukan.' }, 404)
}
