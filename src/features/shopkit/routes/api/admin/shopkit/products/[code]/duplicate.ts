import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { PRODUCT_CODE, productMissing } from '@/features/shopkit/http'
import { accessOf, productFor } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Duplikat: a hidden copy without stock. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  const result = code && PRODUCT_CODE.test(code) ? await database(c.env).shopkitDuplicateProduct(c.get('user').id, code) : null
  if (!result) return productMissing(c)
  return 'errors' in result ? c.json(result, 422) : c.json(productFor(await accessOf(c), result.product), 201)
}
