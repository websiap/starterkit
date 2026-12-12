import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { productList } from '@/features/shopkit/site/lists'

export const GET: Handler<Env> = (c) => productList(c, c.req.param('slug'))
