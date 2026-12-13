import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { PRODUCT_CODE, productMissing } from '@/features/shopkit/http'
import { accessOf, productFor } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Takes an archived product back into the lists; it stays hidden until staff activate it. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  const product = code && PRODUCT_CODE.test(code) ? await database(c.env).shopkitRestoreProduct(code) : null
  return product ? c.json(productFor(await accessOf(c), product)) : productMissing(c)
}
