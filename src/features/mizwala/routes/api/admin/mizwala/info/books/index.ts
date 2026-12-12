import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseBook } from '@/features/mizwala/contract'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaBooks())

export const POST: Handler<Env> = async (c) => {
  const input = parseBook(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  return c.json(await database(c.env).mizwalaAddBook(input), 201)
}
