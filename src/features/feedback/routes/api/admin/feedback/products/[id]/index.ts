import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseProductPatch } from '@/features/feedback/contract'
import { idParam, invalid, invalidId, productMissing } from '@/features/feedback/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const product = await database(c.env).feedbackProduct(id)
  return product ? c.json(product) : productMissing(c)
}

/** A partial change: `name`, `widgetDomains`, `aiEnabled`, `aiModel`, `settings` (merged into the saved ones). */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const parsed = parseProductPatch(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const product = await database(c.env).feedbackUpdateProduct(id, parsed.patch)
  return product ? c.json(product) : productMissing(c)
}
