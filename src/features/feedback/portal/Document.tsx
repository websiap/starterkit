import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import type { Product } from '../contract'
import { portalPath } from './format'

export type Meta = {
  /** The page's own title; the product's name is appended. Omit on the portal's home. */
  title?: string
  description?: string
  /** Path inside the portal (`/masukan/cetak-struk`), for the canonical address. */
  path: string
  noindex?: boolean
  /** The tab of the portal's navigation this page belongs to. */
  tab?: 'masukan' | 'roadmap' | 'rilis' | 'bantuan'
}

/** What the client entry (`entry.tsx`) reads from `#fb-data`. */
export type PortalData = {
  product: { id: number; slug: string; name: string; allowGuests: boolean; ssoLoginUrl: string }
  boards: { id: number; name: string; accepts_posts: boolean }[]
  page: 'list' | 'post' | 'roadmap' | 'help' | 'article' | 'changelog'
  /** The post page's post (its comments are rendered by the client). */
  post?: unknown
  /** The board shown, preselected in "Kirim masukan". */
  boardId?: number
  /** The article page's article id ("Apakah ini membantu?"). */
  articleId?: number
}

/** JSON inside a <script>: `<` escaped so the text can never close the tag. */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/** A product's logo URL with its version, or null. */
export const logoUrl = (product: Product) => product.logo_version ? `/p/${product.slug}/logo?v=${product.logo_version}` : null

/**
 * The document of every portal page of a product: title and social tags, the product's colour as the theme's primary
 * colour, its header and navigation, and the client entry with `data`. Write `<Link>` and `<Script>` literally:
 * vite-ssr-components finds them by scanning the source.
 */
export async function portalPage(c: Context<Env>, product: Product, meta: Meta, body: Child, data: PortalData, status: 200 | 404 = 200) {
  const portalTitle = product.settings.portalTitle
  const title = meta.title ? `${meta.title} · ${product.name}` : `${portalTitle} · ${product.name}`
  const origin = new URL(c.req.url).origin
  const url = `${origin}${portalPath(product.slug, meta.path)}`
  const description = (meta.description || `${portalTitle} ${product.name}: kirim masukan, dukung yang kamu perlukan, dan lihat yang sedang dikerjakan.`).replace(/\s+/g, ' ').trim().slice(0, 300)
  const logo = logoUrl(product)
  const color = product.settings.color
  const tab = (name: string, path: string, key: Meta['tab']) =>
    <a href={portalPath(product.slug, path)} aria-current={meta.tab === key ? 'page' : undefined}
      class={`rounded-t-lg px-4 py-3 text-sm font-semibold ${meta.tab === key ? 'bg-background text-foreground' : 'text-foreground/80 hover:text-foreground'}`}>{name}</a>
  const page = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <meta name="description" content={description} />
      {meta.noindex && <meta name="robots" content="noindex" />}
      <link rel="canonical" href={url} />
      <meta property="og:site_name" content={product.name} />
      <meta property="og:title" content={meta.title ?? `${portalTitle} · ${product.name}`} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={/^\/(masukan|bantuan\/artikel|rilis)\/./.test(meta.path) ? 'article' : 'website'} />
      <meta property="og:url" content={url} />
      <meta property="og:locale" content="id_ID" />
      {logo && <meta property="og:image" content={`${origin}${logo}`} />}
      <meta name="twitter:card" content="summary" />
      {logo && <link rel="icon" href={logo} />}
      <meta name="theme-color" content={color} />
      <ViteClient />
      <Link href="/src/features/feedback/portal/portal.css" rel="stylesheet" />
      <style dangerouslySetInnerHTML={{ __html: `:root{--primary:${color};--primary-foreground:#fff;--ring:${color}}` }} />
    </head>
    <body class="min-h-screen bg-background font-sans text-foreground antialiased break-words">
      <header style={`background:color-mix(in srgb, ${color} 12%, white)`}>
        <div class="mx-auto max-w-6xl px-4 pt-5">
          <div class="flex flex-wrap items-center gap-3">
            <a href={portalPath(product.slug)} class="flex min-w-0 items-center gap-3">
              {logo
                ? <img src={logo} alt="" class="size-9 rounded-lg bg-background object-contain" />
                : <span aria-hidden="true" class="grid size-9 place-items-center rounded-lg font-bold text-white" style={`background:${color}`}>{product.name.slice(0, 1).toUpperCase()}</span>}
              <span class="truncate text-lg font-bold">{product.name}</span>
            </a>
            <span class="text-sm text-muted-foreground">{portalTitle}</span>
            <span id="fb-identity" class="ml-auto text-sm text-muted-foreground" />
          </div>
          <nav aria-label="Portal" class="mt-4 flex flex-wrap gap-1">
            {tab('Masukan', '/', 'masukan')}
            {tab('Roadmap', '/roadmap', 'roadmap')}
            {tab('Rilis', '/rilis', 'rilis')}
            {tab('Bantuan', '/bantuan', 'bantuan')}
          </nav>
        </div>
      </header>
      <main class="mx-auto max-w-6xl px-4 pb-16 pt-6">{body}</main>
      <footer class="mx-auto max-w-6xl px-4 pb-10 text-sm text-muted-foreground">Didukung oleh {siteTitle(c.get('publicSettings'))}</footer>
      <script id="fb-data" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(data) }} />
      <Script src="/src/features/feedback/portal/entry.tsx" />
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString(), status)
}

/** The fields of a product the client entry needs. */
export const portalProduct = (product: Product): PortalData['product'] => ({
  id: product.id, slug: product.slug, name: product.name, allowGuests: product.settings.allowGuests, ssoLoginUrl: product.settings.ssoLoginUrl,
})
