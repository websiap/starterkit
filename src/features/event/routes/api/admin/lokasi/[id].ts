import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseLocation } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = { error: 'Lokasi tidak ditemukan.' }

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseLocation(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const location = await database(c.env).eventSaveLocation(input, id)
  return location ? c.json(location) : c.json(missing, 404)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return await database(c.env).eventDeleteLocation(id) ? c.json({ deleted: true }) : c.json(missing, 404)
}
