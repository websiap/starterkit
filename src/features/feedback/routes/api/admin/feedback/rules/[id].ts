import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseRule } from '@/features/feedback/contract'
import { bad, idParam, invalid, invalidId, positiveId } from '@/features/feedback/http'

const ruleMissing = { error: 'Aturan tidak ditemukan.' }

/** `{ productId, title, whenText, instruction, enabled }`. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseRule(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const rule = await database(c.env).feedbackUpdateRule(productId, id, parsed.input)
  return rule ? c.json(rule) : c.json(ruleMissing, 404)
}

/** `?productId=`. Conversations it handed off keep their messages; their rule link is cleared. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  return await database(c.env).feedbackDeleteRule(productId, id) ? c.json({ deleted: true }) : c.json(ruleMissing, 404)
}
