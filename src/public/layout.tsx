import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { ADMIN_HOME } from '@/app.config'
import { PROJECT_PUBLIC } from '@/public/project'
import { t } from '@/locale'

const useTitle = () => siteTitle(useRequestContext<Env>().get('publicSettings'))

/** The uploaded logo (this stylesheet has no dark theme, so always the light one), or the site's name. */
function BrandMark() {
  const settings = useRequestContext<Env>().get('publicSettings')
  const { logo } = brandOf(settings)
  return logo ? <img class="brand-logo" src={logo.light} alt={siteTitle(settings)} /> : <>{siteTitle(settings)}</>
}

const Header = () => <header class="site-header"><a class="brand" href="/"><BrandMark /></a><nav aria-label={t('Navigasi utama')}><a class="admin-link" href={ADMIN_HOME}>{t('Masuk')}</a></nav></header>
const Footer = () => <footer class="site-footer"><span>© {useTitle()}</span></footer>

/** The frame of every server-rendered page: the project's `Layout` (src/project/public.tsx) or the starter's. */
export function PublicLayout({ children }: { children: Child }) {
  const { Layout } = PROJECT_PUBLIC
  return Layout ? <Layout>{children}</Layout> : <div class="public-shell"><Header />{children}<Footer /></div>
}
