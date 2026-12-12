// The frame of the public pages: the starter's header with links to the search and the docs, and a footer that
// credits the data's author on every page (the MIT notices are on /atribusi; docs/wilayah/SPEC.md, "Attribution").
import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { ADMIN_HOME } from '@/app.config'

function BrandMark() {
  const settings = useRequestContext<Env>().get('publicSettings')
  const { logo } = brandOf(settings)
  return logo ? <img class="brand-logo" src={logo.light} alt={siteTitle(settings)} /> : <>{siteTitle(settings)}</>
}

export function Layout({ children }: { children: Child }) {
  return <div class="public-shell">
    <header class="site-header">
      <a class="brand" href="/"><BrandMark /></a>
      <nav class="site-nav" aria-label="Navigasi utama">
        <a href="/cari">Cari</a>
        <a href="/dokumentasi">Dokumentasi</a>
        <a class="admin-link" href={ADMIN_HOME}>Masuk</a>
      </nav>
    </header>
    {children}
    <footer class="site-footer">
      Data wilayah dan kode pos © 2017-2025 Cahya DSN, berlisensi MIT (<a href="/atribusi">atribusi</a>, <a href="/perubahan">perubahan data</a>).
    </footer>
  </div>
}
