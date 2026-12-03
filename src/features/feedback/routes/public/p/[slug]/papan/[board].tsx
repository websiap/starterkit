import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { listPage } from '@/features/feedback/portal/list-page'

/** One public board of a product's portal. */
export const GET: Handler<Env> = (c) => listPage(c, c.req.param('board') ?? '')
