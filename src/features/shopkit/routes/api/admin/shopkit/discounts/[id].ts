import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { DISCOUNT_ID, parseDiscount } from '@/features/shopkit/discount-form'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

const idOf = (id: string | undefined) => (id && DISCOUNT_ID.test(id) ? id : null)

export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const discount = id ? await database(c.env).shopkitGetDiscount(id) : null
  return discount ? c.json(discount) : notFound(c, 'Diskon')
}

export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return notFound(c, 'Diskon')
  const parsed = parseDiscount(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveDiscount(parsed.value, id)
  if (!result) return notFound(c, 'Diskon')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Deletes the discount; orders keep its name and amount. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const result = id ? await database(c.env).shopkitDeleteDiscount(id) : null
  return result ? c.json(result) : notFound(c, 'Diskon')
}
