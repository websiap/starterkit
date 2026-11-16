import type { Child } from 'hono/jsx'
import { PublicShell } from '@/features/ulaslink/public/Shell'

// UlasLink's public pages render their own frame (PublicShell, with each page's meta tags), so the starter's frame
// around server-rendered pages adds nothing; only the 404 page uses it.
export const Layout = ({ children }: { children: Child }) => <>{children}</>

export function NotFound() {
  return (
    <PublicShell
      title="Halaman tidak ditemukan — UlasLink"
      description="Halaman yang Anda cari tidak ditemukan."
      canonicalUrl="https://ulaslink.my.id/404"
    >
      <main id="main" class="faq-hero" style="min-height: 55vh; display: grid; place-content: center;">
        <p class="eyebrow">404 / TIDAK DITEMUKAN</p>
        <h1>Halaman tidak ditemukan.</h1>
        <p class="faq-sub" style="margin-bottom: 1.5rem;">Maaf, halaman yang Anda cari tidak tersedia atau telah dipindahkan.</p>
        <div>
          <a class="cta-primary" href="/">Kembali ke beranda</a>
        </div>
      </main>
    </PublicShell>
  )
}
