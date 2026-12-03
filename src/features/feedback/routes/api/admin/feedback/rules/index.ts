import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { RULE_LIMITS, parseRule } from '@/features/feedback/contract'
import { bad, invalid, invalidId, positiveId, productMissing } from '@/features/feedback/http'

/** `?productId=`: the product's support rules, in order. */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  if (productId === null) return invalidId(c)
  return c.json(await database(c.env).feedbackRules(productId))
}

/** `{ productId, title, whenText, instruction, enabled }`: a new rule, last in order. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseRule(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const rule = await database(c.env).feedbackCreateRule(productId, parsed.input)
  if ('error' in rule) return rule.error === 'missing' ? productMissing(c) : c.json({ error: `Paling banyak ${RULE_LIMITS.count} aturan per produk.` }, 409)
  return c.json(rule, 201)
}
