import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseLine } from '@/features/mizwala/contract'
import { idParam, reply } from '@/features/mizwala/http'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return c.json({ error: 'Buku kas tidak ditemukan.' }, 404)
  const input = parseLine(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return reply(c, await database(c.env).mizwalaAddBookLine(id, input), 'Buku kas tidak ditemukan.', 201)
}
