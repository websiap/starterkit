// The public header (with the guide) and footer around every server-rendered page. The starter's 404 content stays.
import type { Child } from 'hono/jsx'
import { useRequestContext } from 'hono/jsx-renderer'
import { ADMIN_HOME } from '@/app.config'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

const useTitle = () => siteTitle(useRequestContext<Env>().get('publicSettings'))

export function Layout({ children }: { children: Child }) {
  const title = useTitle()
  return <div class="public-shell">
    <header class="site-header"><a class="brand" href="/">{title}</a><nav aria-label="Navigasi utama" class="site-nav"><a href="/panduan">Panduan</a><a class="admin-link" href={ADMIN_HOME}>Masuk</a></nav></header>
    {children}
    <footer class="site-footer"><span>© {title}</span></footer>
  </div>
}
