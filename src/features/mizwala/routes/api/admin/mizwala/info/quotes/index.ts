import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseQuote } from '@/features/mizwala/contract'
import { reply } from '@/features/mizwala/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaQuotes())

export const POST: Handler<Env> = async (c) => {
  const input = parseQuote(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return reply(c, await database(c.env).mizwalaAddQuote(input), 'Kutipan tidak ditemukan.', 201)
}
