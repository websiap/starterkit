import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAudioSchedule } from '@/features/mizwala/contract'
import { reply } from '@/features/mizwala/http'

export const POST: Handler<Env> = async (c) => {
  const input = parseAudioSchedule(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return reply(c, await database(c.env).mizwalaAddAudioSchedule(input), 'Jadwal audio tidak ditemukan.', 201)
}
