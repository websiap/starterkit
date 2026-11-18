import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCapacityGroup } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = { error: 'Kuota tidak ditemukan.' }

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const groupId = idParam(c, 'groupId')
  if (id === null || groupId === null) return invalidId(c)
  const input = parseCapacityGroup(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventSaveCapacityGroup(id, input, groupId)
  return result === null ? c.json(missing, 404) : typeof result === 'string' ? bad(c, result) : c.json({ saved: true })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const groupId = idParam(c, 'groupId')
  if (id === null || groupId === null) return invalidId(c)
  return await database(c.env).eventDeleteCapacityGroup(id, groupId) ? c.json({ deleted: true }) : c.json(missing, 404)
}
