import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { brandOf } from '@/features/brand/brand'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

export type Meta = {
  /** The page's own title; the site's name is appended. Omit on the home page. */
  title?: string
  description?: string
  /** Path of the canonical address (`/courses/tajwid`). */
  path: string
  image?: string
  type?: 'website' | 'article' | 'video.other'
  noindex?: boolean
  jsonLd?: Record<string, unknown>
}

/** `lms.siteUrl` when set (the canonical host), else the request's own origin. */
export function baseUrl(c: Context<Env>): string {
  return c.get('publicSettings')?.['lms.siteUrl'] || new URL(c.req.url).origin
}

/** JSON inside a <script>: `<` escaped so the text can never close the tag. */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

/** Google Analytics and Tag Manager from the settings (formats validated there: `G-…`, `GTM-…`). */
function Analytics({ ga, gtm }: { ga?: string; gtm?: string }) {
  return <>
    {gtm && <script dangerouslySetInnerHTML={{ __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${scriptJson(gtm)});` }} />}
    {ga && <script async src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga)}`} />}
    {ga && <script dangerouslySetInnerHTML={{ __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config',${scriptJson(ga)});` }} />}
  </>
}

/**
 * The document of every public page of the lms plugin: title and social tags, structured data, analytics, the theme's
 * stylesheet, header and footer. `island` mounts the React bundle (site/main.tsx) on `#lms-root`, with `data` read from
 * a JSON script tag. Write `<Link>` and `<Script>` literally: vite-ssr-components finds them by scanning the source.
 */
export async function publicPage(c: Context<Env>, meta: Meta, body: Child, island?: { page: string; data: unknown }) {
  const settings = c.get('publicSettings')
  const site = siteTitle(settings)
  const title = meta.title ? `${meta.title} · ${site}` : site
  const base = baseUrl(c)
  const url = `${base}${meta.path}`
  const description = (meta.description || settings?.['lms.siteDescription'] || '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const image = meta.image || settings?.['lms.ogImage'] || ''
  // These pages have no dark theme (no theme script), so the light logo always.
  const { logo } = brandOf(settings)
  const page = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      {description && <meta name="description" content={description} />}
      {meta.noindex && <meta name="robots" content="noindex" />}
      <link rel="canonical" href={url} />
      <meta property="og:site_name" content={site} />
      <meta property="og:title" content={meta.title ?? site} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:type" content={meta.type ?? 'website'} />
      <meta property="og:url" content={url} />
      <meta property="og:locale" content="id_ID" />
      {image && <meta property="og:image" content={image} />}
      <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'} />
      {meta.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(meta.jsonLd) }} />}
      <Analytics ga={settings?.['lms.gaId']} gtm={settings?.['lms.gtmId']} />
      <ViteClient />
      <Link href="/src/features/lms/site/site.css" rel="stylesheet" />
      <BrandHead settings={settings} />
    </head>
    <body class="min-h-screen bg-background font-sans text-foreground antialiased">
      <header class="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <a href="/" class="min-w-0 truncate font-semibold tracking-tight">
            {logo ? <img src={logo.light} alt={site} class="block h-9 w-auto max-w-[60vw] object-contain" /> : site}
          </a>
          <a href="/app" class="shrink-0 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">Kursus saya</a>
        </div>
      </header>
      {body}
      <footer class="mx-auto max-w-6xl px-4 py-10 text-sm text-muted-foreground">© {new Date().getFullYear()} {site}</footer>
      {island && <script id="lms-data" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(island.data) }} />}
      {island && <Script src="/src/features/lms/site/main.tsx" />}
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** The island's mount point; `children` show until React takes over (or without JavaScript). */
export const Island = ({ page, class: className, children }: { page: string; class?: string; children?: Child }) =>
  <div id="lms-root" data-page={page} class={className}>{children}</div>
