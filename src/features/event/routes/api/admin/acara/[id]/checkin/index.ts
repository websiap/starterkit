import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCheckinList } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Shared by POST (create) and PUT `.../checkin/:listId` (edit). */
export async function saveList(c: Context<Env>, listId?: number) {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCheckinList(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const list = await database(c.env).eventSaveCheckinList(id, input, listId)
  if (typeof list === 'string') return bad(c, list)
  return list ? c.json(list, listId === undefined ? 201 : 200) : listId === undefined ? eventMissing(c) : c.json({ error: 'Daftar check-in tidak ditemukan.' }, 404)
}

export const POST: Handler<Env> = (c) => saveList(c)
