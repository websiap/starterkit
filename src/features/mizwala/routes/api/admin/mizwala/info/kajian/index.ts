import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseKajian } from '@/features/mizwala/contract'
import { reply } from '@/features/mizwala/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaKajian())

export const POST: Handler<Env> = async (c) => {
  const input = parseKajian(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return reply(c, await database(c.env).mizwalaAddKajian(input), 'Kajian tidak ditemukan.', 201)
}
