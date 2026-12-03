import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { IDLE_LOADER, loaderConfig, loaderScript } from '@/features/feedback/widget/loader'

/** `?p=<slug>`: the product's widget loader (widget/loader.ts), cached 5 minutes. */
export const GET: Handler<Env> = async (c) => {
  const product = await database(c.env).feedbackPublicProduct(c.req.query('p') ?? '')
  const script = product?.settings.widgetEnabled ? loaderScript(loaderConfig(product, new URL(c.req.url).origin)) : IDLE_LOADER
  return c.body(script, 200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  })
}
