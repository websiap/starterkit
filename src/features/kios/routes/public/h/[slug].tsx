import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderStorefront } from '@/features/kios/site/render'

/** A storefront tab other than the home page (SPEC 4). */
export const GET: Handler<Env> = (c) => renderStorefront(c, c.req.param('slug') ?? '')
