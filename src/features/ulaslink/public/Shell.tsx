// The frame of UlasLink's public pages: meta tags for search and sharing, fonts, header, and footer.
import type { Child } from 'hono/jsx'

export function PublicShell({
  title,
  description,
  canonicalUrl,
  jsonLd,
  children,
}: {
  title: string
  description: string
  canonicalUrl: string
  jsonLd?: Record<string, unknown>
  children: Child
}) {
  const imageUrl = `${new URL(canonicalUrl).origin}/og-image.webp`
  return (
    <>
      <meta name="description" content={description} />
      <link rel="canonical" href={canonicalUrl} />
      <meta name="robots" content="index, follow" />

      <meta property="og:type" content="website" />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:site_name" content="UlasLink" />
      <meta property="og:image" content={imageUrl} />
      <meta property="og:locale" content="id_ID" />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={imageUrl} />

      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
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
        <a class="wordmark" href="/">UlasLink</a>
        <nav class="topnav" aria-label="Navigasi utama">
          <a class="nav-link" href="/#cara-kerja">Cara kerja</a>
          <a class="nav-link" href="/#fitur">Fitur</a>
          <a class="nav-link" href="/faq">FAQ</a>
          <a class="nav-cta" href="/pesan">Pesan Kartu</a>
          <a class="nav-cta nav-cta-ghost" href="/admin">Dashboard</a>
        </nav>
        <details class="mobile-nav">
          <summary aria-label="Buka menu">Menu</summary>
          <nav class="mobile-nav-panel" aria-label="Navigasi seluler">
            <a href="/#cara-kerja">Cara kerja</a>
            <a href="/#fitur">Fitur</a>
            <a href="/faq">FAQ</a>
            <a href="/pesan">Pesan Kartu</a>
            <a href="/admin">Dashboard</a>
          </nav>
        </details>
      </header>

      {children}

      <footer>
        <div class="footer-inner">
          <div class="footer-brand">
            <p class="footer-name">UlasLink</p>
            <p class="footer-desc">Kartu pintar NFC &amp; QR Code untuk mengarahkan pelanggan ke Google Review bisnis Anda.</p>
          </div>
          <nav class="footer-nav" aria-label="Navigasi footer">
            <a href="/">Beranda</a>
            <a href="/faq">FAQ</a>
            <a href="/pesan">Pesan Kartu</a>
            <a href="/admin">Dashboard</a>
          </nav>
        </div>
        <p class="footer-copy">© 2026 UlasLink — kartu NFC &amp; QR untuk Google Review.</p>
      </footer>
    </>
  )
}
