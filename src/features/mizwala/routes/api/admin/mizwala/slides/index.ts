import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseSlide } from '@/features/mizwala/contract'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaSlides())

export const POST: Handler<Env> = async (c) => {
  const input = parseSlide(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).mizwalaAddSlide(input)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201)
}
