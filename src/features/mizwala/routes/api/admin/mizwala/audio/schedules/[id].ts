import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAudioSchedule } from '@/features/mizwala/contract'
import { idParam, reply } from '@/features/mizwala/http'

const NOT_FOUND = 'Jadwal audio tidak ditemukan.'

export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return c.json({ error: NOT_FOUND }, 404)
  const input = parseAudioSchedule(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return reply(c, await database(c.env).mizwalaUpdateAudioSchedule(id, input), NOT_FOUND)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return reply(c, id === null ? null : await database(c.env).mizwalaDeleteAudioSchedule(id), NOT_FOUND)
}
