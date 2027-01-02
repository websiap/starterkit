// Ruang's public header, footer, and 404 page (replacing the starter's; see src/public/project.ts).
import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { brandOf } from '@/features/brand/brand'
import type { SiteFrame, SiteLink } from '@/features/cms/site/contract'
import { siteFrameOf } from '@/features/cms/site/frame'
import { SOCIALS, inkOn, lookOf, onColor, type Look } from '@/features/cms/site/look'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The logo from "Logo & aplikasi", or the site's name in lowercase followed by the accent dot. */
const Brand = () => {
  const settings = useRequestContext<Env>().get('publicSettings')
  const { logo } = brandOf(settings)
  return <a class="brand" href="/">{logo
    ? <img class="brand-logo" src={logo.light} alt={siteTitle(settings)} />
    : <>{siteTitle(settings).toLowerCase()}<span>.</span></>}</a>
}

const external = { target: '_blank', rel: 'noopener' }
const Links = ({ links }: { links: SiteLink[] }) => <ul>{links.map(link => <li>
  <a href={link.href} {...(/^https?:/i.test(link.href) ? external : {})}>{link.label}</a>
  {link.children && <Links links={link.children} />}
</li>)}</ul>

const Header = ({ links }: { links: SiteLink[] }) => <header class="site-header"><Brand />
  {links.length > 0 && <nav aria-label="Navigasi utama"><Links links={links} /></nav>}
</header>

const Footer = ({ links, look }: { links: SiteLink[]; look: Look }) => {
  const socials = SOCIALS.filter(([field]) => look[field])
  return <footer class="site-footer"><Brand />
    {look.footerText && <span>{look.footerText.split(/\n+/).map((line, index) => <>{index > 0 && <br />}{line}</>)}</span>}
    {(look.address || look.email || look.whatsapp) && <address>
      {look.address && <span>{look.address}</span>}
      {look.email && <a href={`mailto:${look.email}`}>{look.email}</a>}
      {look.whatsapp && <a href={`https://wa.me/${look.whatsapp}`} {...external}>WhatsApp {look.whatsapp}</a>}
    </address>}
    {socials.length > 0 && <ul class="socials">{socials.map(([field, label]) => <li><a href={look[field]} {...external}>{label}</a></li>)}</ul>}
    {links.length > 0 && <nav aria-label="Menu bawah"><Links links={links} /></nav>}
  </footer>
}

/** The accent color, the color of text on it, and the shade of it that reads as text. Only checked colors get here. */
const colors = (accent: string) => accent ? `--accent:${accent};--on-accent:${onColor(accent)};--accent-ink:${inkOn(accent)};--accent-soft:color-mix(in srgb,${accent} 16%,#fff)` : undefined

/** The page's route brings the menus with its content; other pages (404) ask for them. */
export const Layout = async ({ children }: { children: Child }) => {
  const c = useRequestContext<Env>()
  const look = lookOf(c.get('publicSettings'))
  const frame = siteFrameOf(c) ?? await database(c.env).cmsSiteFrame() as SiteFrame
  return <div class="public-shell" style={colors(look.accent)} data-font={look.font || undefined}>
    <Header links={frame.header} />{children}<Footer links={frame.footer} look={look} />
  </div>
}

export const NotFound = () => <main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman ini belum punya cerita.</h1><a class="button" href="/">Kembali ke beranda</a></main>
