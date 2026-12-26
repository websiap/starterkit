// The frame of UlasLink's public pages: meta tags for search and sharing, fonts, header, and footer. It carries the
// site's own name; what promotes cards shows only when the admin filled in a shop (shops.ts).
import type { Child } from 'hono/jsx'
import { useRequestContext } from 'hono/jsx-renderer'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { scriptJson } from '../html'
import { cardShop } from './shops'

export function PublicShell({
  title,
  description,
  jsonLd,
  children,
}: {
  title: string
  description: string
  jsonLd?: Record<string, unknown>
  children: Child
}) {
  const c = useRequestContext<Env>()
  const { origin } = new URL(c.req.url)
  const canonicalUrl = origin + c.req.path
  const name = siteTitle(c.get('publicSettings'))
  const shop = cardShop(c.get('publicSettings'))
  const signIn = shop ? { href: '/admin', label: 'Dashboard' } : { href: '/login', label: 'Masuk' }
  const imageUrl = `${origin}/og-image.webp`
  const summary = shop
    ? 'Kartu pintar NFC & QR Code untuk mengarahkan pelanggan ke Google Review bisnis Anda.'
    : 'Kode QR dan NFC yang membuka halaman ulasan Google sebuah usaha.'
  return (
    <>
      <meta name="description" content={description} />
      <link rel="canonical" href={canonicalUrl} />
      <meta name="robots" content="index, follow" />

      <meta property="og:type" content="website" />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:site_name" content={name} />
      {/* The picture is of a card that is for sale. */}
      {shop && <meta property="og:image" content={imageUrl} />}
      <meta property="og:locale" content="id_ID" />

      <meta name="twitter:card" content={shop ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      {shop && <meta name="twitter:image" content={imageUrl} />}

      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: scriptJson(jsonLd) }}
        />
      )}

      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Work+Sans:wght@400;500;600&display=swap"
        rel="stylesheet"
      />

      <a class="skip-link" href="#main">Lompat ke konten</a>
      <header class="topbar">
        <a class="wordmark" href="/">{name}</a>
        <nav class="topnav" aria-label="Navigasi utama">
          {shop && <a class="nav-link" href="/#cara-kerja">Cara kerja</a>}
          {shop && <a class="nav-link" href="/#fitur">Fitur</a>}
          <a class="nav-link" href="/faq">FAQ</a>
          {shop && <a class="nav-cta" href="/pesan">Pesan Kartu</a>}
          <a class="nav-cta nav-cta-ghost" href={signIn.href}>{signIn.label}</a>
        </nav>
        <details class="mobile-nav">
          <summary aria-label="Buka menu">Menu</summary>
          <nav class="mobile-nav-panel" aria-label="Navigasi seluler">
            {shop && <a href="/#cara-kerja">Cara kerja</a>}
            {shop && <a href="/#fitur">Fitur</a>}
            <a href="/faq">FAQ</a>
            {shop && <a href="/pesan">Pesan Kartu</a>}
            <a href={signIn.href}>{signIn.label}</a>
          </nav>
        </details>
      </header>

      {children}

      <footer>
        <div class="footer-inner">
          <div class="footer-brand">
            <p class="footer-name">{name}</p>
            <p class="footer-desc">{summary}</p>
          </div>
          <nav class="footer-nav" aria-label="Navigasi footer">
            <a href="/">Beranda</a>
            <a href="/faq">FAQ</a>
            {shop && <a href="/pesan">Pesan Kartu</a>}
            <a href={signIn.href}>{signIn.label}</a>
          </nav>
        </div>
        <p class="footer-copy">© 2026 {name}{shop && ' — kartu NFC & QR untuk Google Review.'}</p>
      </footer>
    </>
  )
}
