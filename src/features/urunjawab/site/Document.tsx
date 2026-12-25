import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { brandOf } from '@/features/brand/brand'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { EMPTY } from '../app/styles'
import { Avatar, Icon, OUTLINE, PRIMARY, loginPath } from './parts'
import type { Session } from './session'

export type Meta = {
  /** The page's own title; the site's name is appended. Omit on the front page. */
  title?: string
  description?: string
  /** The address search engines should keep. */
  canonical?: string
  noindex?: boolean
  /** Structured data (schema.org). */
  jsonLd?: object
  /** What the search box shows. */
  query?: string
}
/** What the client entry (entry.tsx) reads from `#uj-data`. */
export type PageData =
  | { page: 'question'; id: number; title: string; createTag: boolean; form: AnswerForm | null }
  | { page: 'ask'; title: string; approved: boolean; createTag: boolean; turnstile: string }
  | { page: 'edit'; id: number; createTag: boolean }
  | { page: 'other' }
export type AnswerForm = { approved: boolean; turnstile: string }

/** JSON inside a <script>: `<` escaped so the text can never close the tag. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')
// Sets the theme class before first paint, as src/renderer.tsx does for the app.
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`

const GHOST = 'inline-flex h-8 items-center justify-center rounded-md px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50'

/**
 * The document of every public page. Visitors get plain HTML without a script; a signed-in person also gets the client
 * entry with `data`. Write `<Link>` and `<Script>` literally: vite-ssr-components finds them by scanning the source.
 */
export async function page(c: Context<Env>, session: Session | null, meta: Meta, body: Child, data: PageData = { page: 'other' }, status: 200 | 404 = 200) {
  const settings = c.get('publicSettings')
  const site = siteTitle(settings), { logo, display } = brandOf(settings)
  const title = meta.title ? `${meta.title} · ${site}` : site
  const { origin, pathname, search } = new URL(c.req.url)
  const description = (meta.description || `${site}: komunitas tanya jawab. Cari jawaban, ajukan pertanyaan, dan bantu orang lain.`).slice(0, 300)
  const canonical = meta.canonical && origin + meta.canonical
  const person = session && { name: session.user.display_name || session.user.username, avatar: session.user.avatar_url ?? '' }
  // The admin panel's sidebar holds moderation too.
  const panel = session?.user.role === 'admin' ? { href: '/admin', label: 'Panel admin', icon: 'dashboard' } as const
    : session?.counts.moderation ? { href: '/app/moderasi', label: 'Moderasi', icon: 'shield' } as const : null
  const unread = session?.counts.unread ?? 0
  const html = <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
      <title>{title}</title>
      <meta name="description" content={description} />
      {(meta.noindex || status === 404) && <meta name="robots" content="noindex" />}
      {canonical && <link rel="canonical" href={canonical} />}
      <meta property="og:site_name" content={site} />
      <meta property="og:title" content={meta.title ?? site} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={meta.jsonLd ? 'article' : 'website'} />
      {canonical && <meta property="og:url" content={canonical} />}
      <meta property="og:locale" content="id_ID" />
      <meta name="twitter:card" content="summary" />
      <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      <ViteClient />
      <Link href="/src/features/urunjawab/site/site.css" rel="stylesheet" />
      <BrandHead settings={settings} />
      {meta.jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(meta.jsonLd) }} />}
    </head>
    <body class="flex min-h-svh flex-col">
      <a href="#konten" class="sr-only focus:not-sr-only focus:p-3">Langsung ke isi</a>
      <header class="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 max-sm:gap-x-2">
          <a href="/" class="flex min-w-0 items-center gap-2 font-semibold max-sm:flex-1 max-sm:basis-0">
            {logo ? <><img src={logo.light} alt={display === 'logo' ? site : ''} class="h-8 max-w-40 object-contain dark:hidden" /><img src={logo.dark} alt={display === 'logo' ? site : ''} class="hidden h-8 max-w-40 object-contain dark:block" /></>
              : <span aria-hidden="true" class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">{[...site][0]!.toUpperCase()}</span>}
            {!(logo && display === 'logo') && <span class="truncate">{site}</span>}
          </a>
          <form action="/cari" role="search" class="relative order-last w-full sm:order-none sm:ml-4 sm:max-w-sm sm:flex-1">
            <Icon name="search" class="pointer-events-none absolute top-2.5 left-3 text-muted-foreground" />
            <input name="q" type="search" required aria-label="Cari pertanyaan" placeholder="Cari pertanyaan" value={meta.query ?? ''} maxlength={150}
              class="h-9 w-full min-w-0 rounded-md border border-input bg-transparent pr-3 pl-9 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm dark:bg-input/30" />
          </form>
          <nav aria-label="Menu utama" class="ml-auto flex items-center gap-1.5 max-sm:gap-0.5">
            <a href="/tag" class={`${GHOST} max-sm:hidden`}>Tag</a>
            {panel && <a href={panel.href} aria-label={panel.label} title={panel.label} class={`${GHOST} gap-2 max-md:size-8 max-md:px-0`}><Icon name={panel.icon} /><span class="max-md:hidden">{panel.label}</span></a>}
            {person ? <>
              <a href="/app" class="relative flex size-9 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label={`Notifikasi, ${unread} belum dibaca`}><Icon name="bell" />
                {unread > 0 && <span class="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.65rem] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}</a>
              <a href="/app/tulisan" aria-label="Halaman saya" title="Halaman saya" class="rounded-full"><Avatar person={person} size="size-8" /></a>
            </> : <a href={loginPath(pathname + search)} rel="nofollow" class={GHOST}>Masuk</a>}
            <a href="/tanya" rel="nofollow" class={`${PRIMARY} ml-1 h-8 px-3 max-sm:px-3`}>Bertanya</a>
          </nav>
        </div>
      </header>
      <main id="konten" class="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:py-8">{body}</main>
      <footer class="border-t"><div class="mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-2 px-4 py-6 text-sm text-muted-foreground">
        <span>{site}</span><a class="hover:underline sm:ml-auto" href="/tag">Semua tag</a></div></footer>
      {session && <>
        <script id="uj-data" type="application/json" dangerouslySetInnerHTML={{ __html: scriptJson(data) }} />
        <Script src="/src/features/urunjawab/site/entry.tsx" />
      </>}
    </body>
  </html>
  // A page can show who is signed in and what only they may see: no shared cache keeps it.
  return c.html('<!DOCTYPE html>' + await html.toString(), status, { 'Cache-Control': 'private, no-cache' })
}

/** A page that says something is not there, with a way on. */
export const notFound = (c: Context<Env>, session: Session | null, title = 'Halaman tidak ditemukan') => page(c, session, { title }, <div class={`${EMPTY} space-y-4`}>
  <h1 class="text-lg font-semibold text-foreground">{title}</h1><p>Mungkin sudah dihapus atau alamatnya salah.</p><a class={OUTLINE} href="/">Lihat semua pertanyaan</a>
</div>, undefined, 404)
