// Ruang's public header, footer, and 404 page (replacing the starter's; see src/public/project.ts).
import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import type { SiteFrame, SiteLink } from '@/features/cms/site/contract'
import { siteFrameOf } from '@/features/cms/site/frame'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

// The brand is the site title (setting `site.title`, default APP_NAME) in lowercase, followed by the accent dot.
const Brand = () => <a class="brand" href="/">{siteTitle(useRequestContext<Env>().get('publicSettings')).toLowerCase()}<span>.</span></a>

const Links = ({ links }: { links: SiteLink[] }) => <ul>{links.map(link => <li>
  <a href={link.href} {...(/^https?:/i.test(link.href) ? { target: '_blank', rel: 'noopener' } : {})}>{link.label}</a>
  {link.children && <Links links={link.children} />}
</li>)}</ul>

const Header = ({ links }: { links: SiteLink[] }) => <header class="site-header"><Brand /><nav aria-label="Navigasi utama">
  {links.length > 0 && <Links links={links} />}
  <a class="admin-link" href="/admin">Kelola konten <span aria-hidden="true">↗</span></a>
</nav></header>

const Footer = ({ links }: { links: SiteLink[] }) => <footer class="site-footer"><Brand /><span>Sebuah ruang untuk berbagi cerita.</span>
  {links.length > 0 && <nav aria-label="Menu bawah"><Links links={links} /></nav>}
</footer>

/** The page's route brings the menus with its content; other pages (404) ask for them. */
export const Layout = async ({ children }: { children: Child }) => {
  const c = useRequestContext<Env>()
  const frame = siteFrameOf(c) ?? await database(c.env).cmsSiteFrame() as SiteFrame
  return <div class="public-shell"><Header links={frame.header} />{children}<Footer links={frame.footer} /></div>
}

export const NotFound = () => <main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman ini belum punya cerita.</h1><a class="button" href="/">Kembali ke beranda</a></main>
