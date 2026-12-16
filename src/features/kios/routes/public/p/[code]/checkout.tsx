import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderProduct } from '@/features/kios/site/render'

/** The checkout of a product (SPEC 8): 404 like its product page when the product does not show. */
export const GET: Handler<Env> = (c) => {
  const code = c.req.param('code') ?? ''
  return renderProduct(c, /^[a-z0-9]{12}$/.test(code) ? code : '000000000000', true)
}
