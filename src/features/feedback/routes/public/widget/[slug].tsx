import type { Handler } from 'hono'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { frameAncestors } from '@/features/feedback/contract'
import { logoUrl, scriptJson } from '@/features/feedback/portal/Document'
import { aiOn } from '@/features/feedback/http'
import type { WidgetData } from '@/features/feedback/widget/data'

/**
 * The widget inside the customer's page (an iframe the loader adds): its own small document, not the SPA. A boot
 * script answers the loader while the panel is hidden; the full widget loads on the first open. Only the product's
 * widget domains may frame it (`frame-ancestors`, from the same matcher the loader and the boot script use).
 */
export const GET: Handler<Env> = async (c) => {
  const product = await database(c.env).feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product || !product.settings.widgetEnabled) return c.text('Widget tidak ditemukan.', 404)
  const boards = await database(c.env).feedbackPublicBoards(product.id) ?? []
  const data: WidgetData = {
    product: {
      id: product.id, slug: product.slug, name: product.name, color: product.settings.color, greeting: product.settings.greeting,
      allowGuests: product.settings.allowGuests, ssoLoginUrl: product.settings.ssoLoginUrl, logo: logoUrl(product),
      assistant: await aiOn(c, product) ? product.settings.assistantName : null,
    },
    domains: product.widget_domains,
    boards: boards.filter(board => board.accepts_posts).map(board => ({ id: board.id, name: board.name })),
  }
  const color = product.settings.color
  const page = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{`Bantuan ${product.name}`}</title>
      <ViteClient />
      <Link href="/src/features/feedback/widget/widget.css" rel="stylesheet" />
      <style dangerouslySetInnerHTML={{ __html: `:root{--primary:${color};--primary-foreground:#fff;--ring:${color}}` }} />
    </head>
    <body class="h-dvh overflow-hidden break-words bg-background font-sans text-foreground antialiased">
      <div id="fw-root" class="h-full" />
      <script id="fw-data" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(data) }} />
      <Script src="/src/features/feedback/widget/boot.ts" />
    </body>
  </html>
  c.header('Content-Security-Policy', `frame-ancestors ${frameAncestors(product.widget_domains)}`)
  c.header('Cache-Control', 'no-store')
  return c.html('<!DOCTYPE html>' + await page.toString())
}
