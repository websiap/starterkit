import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseSlide } from '@/features/mizwala/contract'

const NOT_FOUND = { error: 'Slide tidak ditemukan.' }
const id = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : null

export const PATCH: Handler<Env> = async (c) => {
  const slideId = id(c.req.param('id') ?? '')
  if (slideId === null) return c.json(NOT_FOUND, 404)
  const input = parseSlide(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).mizwalaUpdateSlide(slideId, input)
  if (!result) return c.json(NOT_FOUND, 404)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const slideId = id(c.req.param('id') ?? '')
  const result = slideId === null ? null : await database(c.env).mizwalaDeleteSlide(slideId)
  return result ? c.json(result) : c.json(NOT_FOUND, 404)
}
