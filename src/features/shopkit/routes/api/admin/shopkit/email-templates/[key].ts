import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseEmailTemplate } from '@/features/shopkit/email-templates'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const parsed = parseEmailTemplate(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const saved = await database(c.env).shopkitSaveEmailTemplate(c.req.param('key') ?? '', parsed.value)
  return saved ? c.json(saved) : notFound(c, 'Template')
}

/** Kembalikan ke bawaan. */
export const DELETE: Handler<Env> = async (c) => {
  const restored = await database(c.env).shopkitResetEmailTemplate(c.req.param('key') ?? '')
  return restored ? c.json(restored) : notFound(c, 'Template')
}
