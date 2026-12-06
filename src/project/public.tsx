// The blog's public frame (SPEC §4; replaces the starter's, see src/public/project.ts): header with the logo or name,
// the tagline and the page menu; the sidebar of the `sidebar` layout; the footer with social and feed links; and the
// 404 page. The presets are classes on the shell, styled by src/project/blog.css.
import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import type { PublicSettings } from '@/features/settings/contract'
import { SearchForm } from '@/features/blog/public/views'
import type { Topic } from '@/features/blog/server'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

const SOCIAL = [
  ['blog.socialEmail', 'Email'], ['blog.socialInstagram', 'Instagram'], ['blog.socialX', 'X'], ['blog.socialFacebook', 'Facebook'],
  ['blog.socialYoutube', 'YouTube'], ['blog.socialGithub', 'GitHub'], ['blog.socialLinkedin', 'LinkedIn'],
] as const

/** The preset classes of the shell, from the settings (unknown values fall back to the defaults). */
export function presetClasses(settings: PublicSettings | undefined): string {
  const pick = <T extends string>(value: unknown, allowed: readonly T[]): T => (allowed.includes(value as T) ? value as T : allowed[0]!)
  return [
    'blog-shell',
    `layout-${pick(settings?.['blog.layout'], ['minimal', 'majalah', 'sidebar'])}`,
    `accent-${pick(settings?.['blog.accent'], ['biru', 'hijau', 'ungu', 'merah', 'oranye', 'abu'])}`,
    `font-${pick(settings?.['blog.font'], ['sans', 'serif', 'mono'])}`,
    `scheme-${pick(settings?.['blog.colorScheme'], ['auto', 'terang', 'gelap'])}`,
  ].join(' ')
}

function Brand({ settings }: { settings: PublicSettings | undefined }) {
  const { logo } = brandOf(settings)
  const title = siteTitle(settings)
  return <a class="brand" href="/" rel="home">
    {logo ? logo.dark === logo.light ? <img class="brand-logo" src={logo.light} alt={title} /> : <>
      <img class="brand-logo logo-light" src={logo.light} alt={title} />
      <img class="brand-logo logo-dark" src={logo.dark} alt={title} />
    </> : title}
  </a>
}

function TopicList({ title, items, path, prefix = '' }: { title: string; items: Topic[]; path: string; prefix?: string }) {
  if (!items.length) return null
  return <section class="sidebar-section">
    <h2>{title}</h2>
    <ul>{items.map((topic) => <li><a href={`${path}${topic.slug}`}>{prefix}{topic.name}</a> <span class="count">{topic.count}</span></li>)}</ul>
  </section>
}

function Sidebar({ settings, topics }: { settings: PublicSettings | undefined; topics: { categories: Topic[]; tags: Topic[] } }) {
  const name = settings?.['blog.authorName']
  return <aside class="blog-sidebar" aria-label="Kolom samping">
    <SearchForm id="cari-samping" />
    {name && <section class="sidebar-section"><h2>Tentang</h2><p class="author-name">{name}</p>{settings?.['blog.authorBio'] && <p>{settings['blog.authorBio']}</p>}</section>}
    <TopicList title="Kategori" items={topics.categories} path="/kategori/" />
    <TopicList title="Tag" items={topics.tags} path="/tag/" prefix="#" />
  </aside>
}

export const Layout = async ({ children }: { children: Child }) => {
  const c = useRequestContext<Env>()
  const settings = c.get('publicSettings')
  const sidebar = settings?.['blog.layout'] === 'sidebar'
  const { menu, topics } = await database(c.env).blogPublicLayout(sidebar)
  const tagline = settings?.['blog.tagline']
  const social = SOCIAL.flatMap(([key, label]) => {
    const value = settings?.[key]
    return value ? [{ label, href: key === 'blog.socialEmail' ? `mailto:${value}` : value }] : []
  })
  return <div class={presetClasses(settings)}>
    <a class="skip-link" href="#isi">Langsung ke isi</a>
    <header class="blog-header">
      <div class="blog-header-inner">
        <div class="blog-brand"><Brand settings={settings} />{tagline && <p class="tagline">{tagline}</p>}</div>
        <nav class="blog-nav" aria-label="Navigasi utama">
          <ul>
            {menu.map((item) => <li><a href={`/${item.slug}`} aria-current={c.req.path === `/${item.slug}` ? 'page' : undefined}>{item.title}</a></li>)}
            <li><a href="/arsip" aria-current={c.req.path === '/arsip' ? 'page' : undefined}>Arsip</a></li>
            <li><a href="/cari" aria-current={c.req.path === '/cari' ? 'page' : undefined}>Cari</a></li>
          </ul>
        </nav>
      </div>
    </header>
    <div class="blog-body">
      {children}
      {topics && <Sidebar settings={settings} topics={topics} />}
    </div>
    <footer class="blog-footer">
      <div class="blog-footer-inner">
        {social.length > 0 && <ul class="social" aria-label="Media sosial">{social.map((link) => <li><a href={link.href} rel="me noopener">{link.label}</a></li>)}</ul>}
        <p><a href="/feed.xml">Feed RSS</a> · © {siteTitle(settings)}</p>
      </div>
    </footer>
  </div>
}

export const NotFound = () => <main class="blog-main not-found" id="isi">
  <p class="kicker">404</p>
  <h1>Halaman tidak ditemukan</h1>
  <p>Alamat ini tidak ada, atau artikelnya belum terbit. Coba cari, atau kembali ke beranda.</p>
  <SearchForm id="cari-404" />
  <p><a class="button" href="/">Kembali ke beranda</a></p>
</main>
