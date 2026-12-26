import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { infaqPage } from '@/features/infaqlink/site/page'

export const GET: Handler<Env> = (c) => infaqPage(c, { linkId: c.req.param('id') ?? null, link: null })
