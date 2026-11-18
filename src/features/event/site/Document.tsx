import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

export type Meta = { title: string; description?: string; path: string; noindex?: boolean }

/**
 * The document of every public page of the event plugin: social tags, its own stylesheet (Tailwind, the starter's
 * theme), the organizer's header and footer. `island` mounts the React bundle (site/main.tsx) on the element with id
 * `event-root`, reading `data` from a JSON script tag. Write `<Link>` and `<Script>` literally: vite-ssr-components
 * finds them by scanning the source.
 */
export async function publicPage(c: Context<Env>, meta: Meta, body: Child, island?: { page: string; data: unknown }) {
  const organizer = siteTitle(c.get('publicSettings'))
  const title = meta.title === organizer ? organizer : `${meta.title} · ${organizer}`
  const url = new URL(meta.path, c.req.url).toString()
  const description = (meta.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  c.header('Cache-Control', 'no-store')
  const page = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      {description && <meta name="description" content={description} />}
      {meta.noindex && <meta name="robots" content="noindex" />}
      <meta property="og:title" content={meta.title} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:type" content="website" />
      <meta property="og:url" content={url} />
      <meta property="og:site_name" content={organizer} />
      <meta name="twitter:card" content="summary" />
      <link rel="canonical" href={url} />
      <ViteClient />
      <Link href="/src/features/event/site/site.css" rel="stylesheet" />
    </head>
    <body class="min-h-screen bg-muted/40 text-foreground antialiased print:bg-white">
      <header class="border-b bg-background print:hidden">
        <div class="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <a href="/" class="font-semibold tracking-tight">{organizer}</a>
          <a href="/cek-pesanan" class="text-sm text-muted-foreground hover:text-foreground">Cek pesanan</a>
        </div>
      </header>
      <main class="mx-auto max-w-5xl px-4 py-8">{body}</main>
      <footer class="mx-auto max-w-5xl px-4 pb-10 text-sm text-muted-foreground print:hidden">© {organizer}</footer>
      {island && <script id="event-data" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify(island.data).replace(/</g, '\\u003c') }} />}
      {island && <Script src="/src/features/event/site/main.tsx" />}
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** The island's mount point; `children` show until React takes over (or without JavaScript). */
export const Island = ({ page, children }: { page: string; children?: Child }) => <div id="event-root" data-page={page}>{children}</div>
