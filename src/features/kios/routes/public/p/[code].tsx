import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderProduct } from '@/features/kios/site/render'

/** A digital product's page (SPEC 4, 7). */
export const GET: Handler<Env> = (c) => {
  const code = c.req.param('code') ?? ''
  return /^[a-z0-9]{12}$/.test(code) ? renderProduct(c, code) : renderProduct(c, '000000000000')
}
