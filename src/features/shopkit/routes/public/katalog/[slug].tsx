import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { catalogPage } from '@/features/shopkit/site/lists'

export const GET: Handler<Env> = (c) => catalogPage(c, c.req.param('slug') ?? '')
