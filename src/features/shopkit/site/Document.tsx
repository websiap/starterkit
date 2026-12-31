import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { brandOf } from '@/features/brand/brand'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PUBLIC_STORE_CACHE_CONTROL } from '../cache'
import { affiliateHeadScript } from '../affiliate-contract'
import { whatsappLink } from '../format'
import { dayIn } from '../report'
import { trackingNames, type PageTracking } from '../tracking'

export type Meta = { title: string; description?: string; path: string; noindex?: boolean; image?: string | null; cacheControl?: string
  /** Proves to Google that the store is the seller's (Apps > Google Merchant); on the home page only. */
  googleVerification?: string
  /** Structured data for search engines (schema.org). */
  jsonLd?: object
  /**
   * The page may run tracking tags (Apps > Pelacakan). Off unless a page says so, and the pages that do are listed in
   * tracking.test.ts: tags send the page's address and may read the page itself, so never a page whose address is one
   * buyer's. `apart`: a page where the buyer fills something in; its tags run in an empty frame beside it (tagFrame).
   */
  tags?: true | 'apart' }

/** JSON inside a `<script>`: nothing in it can close the tag. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

export const mediaUrl = (key: string) => `/media/${key}`

/**
 * The document of every storefront page: social tags, the storefront stylesheet (Tailwind, the starter's theme), the
 * store's header and footer. `island` mounts the React bundle (site/main.tsx) on `#shopkit-root`, reading its data
 * from `#shopkit-data`. The bundle loads on every page (it keeps the cart count in the header). Write `<Link>` and
 * `<Script>` literally: vite-ssr-components finds them by scanning the source.
 */
export async function storePage(c: Context<Env>, meta: Meta, body: Child, island?: { data: unknown }) {
  const settings = c.get('publicSettings')
  const store = siteTitle(settings)
  const { logo } = brandOf(settings)
  const db = database(c.env)
  const { general, pages, tracking, affiliateQuery } = await db.shopkitPageFrame(!!meta.tags)
  // The next page may run tags, and those send the address the visitor came from: only the store's own name.
  if (!meta.tags) c.header('Referrer-Policy', 'strict-origin')
  const title = meta.title === store ? store : `${meta.title} · ${store}`
  const url = new URL(meta.path, c.req.url).toString()
  const description = (meta.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const whatsapp = whatsappLink(general.storePhone)
  const q = c.req.path === '/produk' ? c.req.query('q') ?? '' : ''
  c.header('Cache-Control', meta.cacheControl ?? 'no-store')
  const search = (extra: string) => <form action="/produk" method="get" role="search" class={extra}>
    <label class="sr-only" for={`q-${extra ? 'm' : 'd'}`}>Cari produk</label>
    <input id={`q-${extra ? 'm' : 'd'}`} name="q" type="search" value={q} placeholder="Cari produk…"
      class="h-10 w-full rounded-full border border-input bg-muted/50 px-4 text-sm outline-none focus:border-ring focus:bg-background focus:ring-2 focus:ring-ring/30" />
  </form>
  const page = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      {affiliateQuery && <script dangerouslySetInnerHTML={{ __html: affiliateHeadScript(affiliateQuery) }} />}
      <title>{title}</title>
      {description && <meta name="description" content={description} />}
      {meta.noindex && <meta name="robots" content="noindex" />}
      {meta.googleVerification && <meta name="google-site-verification" content={meta.googleVerification} />}
      <meta property="og:title" content={meta.title} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:type" content="website" />
      <meta property="og:url" content={url} />
      <meta property="og:site_name" content={store} />
      {meta.image && <meta property="og:image" content={new URL(mediaUrl(meta.image), c.req.url).toString()} />}
      <meta name="twitter:card" content={meta.image ? 'summary_large_image' : 'summary'} />
      <link rel="canonical" href={url} />
      {meta.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(meta.jsonLd) }} />}
      <BrandHead settings={settings} />
      <ViteClient />
      <Link href="/src/features/shopkit/site/site.css" rel="stylesheet" />
    </head>
    <body class="flex min-h-screen flex-col bg-background text-foreground antialiased">
      <header class="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div class="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <a href="/" class="flex shrink-0 items-center gap-2 text-lg font-semibold tracking-tight">
            {logo ? <img src={logo.light} alt={store} class="h-9 w-auto max-w-40 object-contain" /> : store}
          </a>
          {search('hidden flex-1 md:block md:max-w-md md:mx-auto')}
          <nav aria-label="Navigasi toko" class="ml-auto flex items-center gap-1 text-sm md:ml-0">
            <a href="/produk" class="hidden rounded-md px-3 py-2 hover:bg-muted sm:inline-block">Produk</a>
            <a href="/akun" class="inline-flex items-center gap-2 rounded-md px-3 py-2 hover:bg-muted" aria-label="Akun">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
              <span class="hidden sm:inline">Akun</span>
            </a>
            <a href="/keranjang" class="relative inline-flex items-center gap-2 rounded-md px-3 py-2 hover:bg-muted" aria-label="Keranjang">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5" aria-hidden="true"><circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" /></svg>
              <span class="hidden sm:inline">Keranjang</span>
              <span data-cart-count hidden class="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-semibold leading-5 text-primary-foreground sm:static sm:min-w-6"></span>
            </a>
          </nav>
        </div>
        <div class="px-4 pb-3 md:hidden">{search('w-full')}</div>
      </header>
      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{body}</main>
      <footer class="border-t bg-muted/40">
        <div class={`mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm text-muted-foreground ${pages.length ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <div class="space-y-1">
            <p class="font-semibold text-foreground">{store}</p>
            {general.storeAddress && <p class="whitespace-pre-line">{general.storeAddress}</p>}
          </div>
          {pages.length > 0 && <nav aria-label="Informasi toko"><ul class="space-y-1">
            {pages.map((p) => <li><a href={`/halaman/${p.slug}`} class="hover:text-foreground">{p.title}</a></li>)}
          </ul></nav>}
          <div class="space-y-1 sm:text-right">
            {whatsapp && <p><a href={whatsapp} target="_blank" rel="noopener" class="hover:text-foreground">WhatsApp {general.storePhone}</a></p>}
            <p><a href="/produk" class="hover:text-foreground">Semua produk</a> · <a href="/konfirmasi" class="hover:text-foreground">Konfirmasi Pembayaran</a>{settings?.['shopkit.resellerSignup'] && <> · <a href="/daftar-reseller" class="hover:text-foreground">Daftar Reseller</a></>}</p>
            {tracking && <p><button type="button" id="shopkit-privacy" class="hover:text-foreground">Pengaturan privasi</button></p>}
            <p>© {dayIn(Date.now(), general.timezone).slice(0, 4)} {store}</p>
          </div>
        </div>
      </footer>
      {island && <script id="shopkit-data" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(island.data) }} />}
      {tracking && <Tags tracking={meta.tags === 'apart' ? { ...tracking, place: 'apart' } : tracking} />}
      <Script src="/src/features/shopkit/site/main.tsx" />
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** The tags' script and what it reads. */
const Tags = ({ tracking }: { tracking: PageTracking }) => <>
  <script id="shopkit-tracking" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(tracking) }} />
  <Script src="/src/features/shopkit/site/tracking.ts" />
</>

/** `/checkout/pelacakan`: the empty page the tags run in while the buyer fills in Checkout (`PageTracking`). 404 without ids. */
export async function tagFrame(c: Context<Env>) {
  const tracking = await database(c.env).shopkitTracking()
  if (!trackingNames(tracking)) return c.notFound()
  c.header('Cache-Control', PUBLIC_STORE_CACHE_CONTROL)
  const page = <html lang="id">
    <head><meta charset="UTF-8" /><title>Checkout · {siteTitle(c.get('publicSettings'))}</title><meta name="robots" content="noindex" /></head>
    <body><Tags tracking={{ ...tracking, place: 'frame' }} /></body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** A storefront page for something that does not exist. */
export function storeNotFound(c: Context<Env>, path: string, title: string, text: string) {
  c.status(404)
  return storePage(c, { title, path, noindex: true }, <div class="mx-auto max-w-md space-y-3 py-16 text-center">
    <h1 class="text-2xl font-semibold">{title}</h1>
    <p class="text-muted-foreground">{text}</p>
    <a href="/produk" class="inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Lihat produk lain</a>
  </div>)
}

/** The island's mount point; `children` show until React takes over (or without JavaScript). */
export const Island = ({ page, children }: { page: string; children?: Child }) => <div id="shopkit-root" data-page={page}>{children}</div>
