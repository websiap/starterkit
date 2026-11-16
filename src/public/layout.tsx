import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { ADMIN_HOME } from '@/app.config'

const useTitle = () => siteTitle(useRequestContext<Env>().get('publicSettings'))

const Header = () => <header class="site-header"><a class="brand" href="/">{useTitle()}</a><nav aria-label="Navigasi utama"><a class="admin-link" href={ADMIN_HOME}>Masuk</a></nav></header>
const Footer = () => <footer class="site-footer"><span>© {useTitle()}</span></footer>

export function PublicLayout({ children }: { children: Child }) {
  return <div class="public-shell"><Header />{children}<Footer /></div>
}
