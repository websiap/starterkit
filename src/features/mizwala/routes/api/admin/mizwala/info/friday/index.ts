import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseFriday } from '@/features/mizwala/contract'

export const POST: Handler<Env> = async (c) => {
  const row = parseFriday(await jsonInput(c))
  if (typeof row === 'string') return c.json({ error: row }, 400)
  return c.json(await database(c.env).mizwalaSaveFriday(row))
}
