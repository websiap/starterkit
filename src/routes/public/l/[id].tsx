import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { infaqPage } from '@/public/infaq'

export const GET: Handler<Env> = (c) => infaqPage(c, c.req.param('id'))
