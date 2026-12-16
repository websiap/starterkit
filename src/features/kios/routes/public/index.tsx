import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderStorefront } from '@/features/kios/site/render'

/** The storefront's home page (SPEC 4). */
export const GET: Handler<Env> = (c) => renderStorefront(c, null)
