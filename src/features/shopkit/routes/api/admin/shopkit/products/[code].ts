import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseProduct } from '@/features/shopkit/contract'
import { PRODUCT_CODE, productMissing } from '@/features/shopkit/http'
import { removeUnused } from '@/features/shopkit/media'
import { can } from '@/features/shopkit/permissions'
import { accessOf, productFor } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  const product = code && PRODUCT_CODE.test(code) ? await database(c.env).shopkitGetProduct(code) : null
  return product ? c.json(productFor(await accessOf(c), product)) : productMissing(c)
}

/** Saves the whole form. Images the save dropped and nothing else uses are deleted. */
export const PUT: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  if (!code || !PRODUCT_CODE.test(code)) return productMissing(c)
  const parsed = parseProduct(await jsonInput(c))
  if ('errors' in parsed) return c.json(parsed, 422)
  const access = await accessOf(c)
  const result = await database(c.env).shopkitSaveProduct(c.get('user').id, parsed.value, code, can(access, 'product.cost'))
  if (!result) return productMissing(c)
  if ('errors' in result) return c.json(result, 422)
  await removeUnused(c.env, result.unusedImages)
  return c.json(productFor(access, result.product))
}

export const DELETE: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  const result = code && PRODUCT_CODE.test(code) ? await database(c.env).shopkitDeleteProduct(code) : null
  if (!result) return productMissing(c)
  await removeUnused(c.env, result.unusedImages)
  return c.json({ ok: true, archived: result.archived })
}
