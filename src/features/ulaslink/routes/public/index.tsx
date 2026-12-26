import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicShell } from '@/features/ulaslink/public/Shell'
import { cardShop } from '@/features/ulaslink/public/shops'

const steps = [
  { n: '1', title: 'Tap atau scan', body: 'Pelanggan cukup menempelkan smartphone ke kartu NFC atau scan QR Code di meja, kasir, atau counter.' },
  { n: '2', title: 'Langsung terhubung', body: 'Pelanggan diarahkan ke halaman Google Review bisnis Anda tanpa mengetik link atau mencari nama bisnis.' },
  { n: '3', title: 'Dapatkan review', body: 'Ulasan masuk ke profil bisnis Anda di Google Maps.' },
]

const features = [
  { title: 'Dashboard multi-bisnis', body: 'Kelola semua bisnis dan tujuan review dari satu dashboard.' },
  { title: 'Link dapat diubah', body: 'Ubah tujuan kartu kapan saja tanpa mencetak kartu baru.' },
  { title: 'Aktivasi mandiri', body: 'Scan QR Code kartu, isi data bisnis, lalu langsung gunakan.' },
]

const categories = ['Cafe & Restoran', 'Salon & Barbershop', 'Klinik', 'Hotel', 'Toko', 'Bengkel', 'Jasa Profesional', 'UMKM']

/** The front page while no shop is filled in: what the site is for, and the way in. */
function PlainHome({ name, origin }: { name: string; origin: string }) {
  const explanation = 'Pelanggan memindai kode QR atau menempelkan HP ke stiker NFC, lalu halaman ulasan Google usaha Anda langsung terbuka.'
  return (
    <PublicShell
      title={name}
      description={explanation}
      jsonLd={{ '@context': 'https://schema.org', '@type': 'WebSite', name, url: origin }}
    >
      <main id="main" class="faq-hero plain-home">
        <h1>{name}</h1>
        <p class="faq-sub">{explanation}</p>
        <div class="hero-actions">
          <a class="cta-primary" href="/login">Masuk</a>
          <a class="cta-ghost" href="/faq">Pertanyaan umum</a>
        </div>
      </main>
    </PublicShell>
  )
}

export const GET: Handler<Env> = (c) => {
  const origin = new URL(c.req.url).origin
  const name = siteTitle(c.get('publicSettings'))
  if (!cardShop(c.get('publicSettings'))) return c.render(<PlainHome name={name} origin={origin} />)

  const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name,
    url: origin,
    logo: `${origin}/logo.svg`,
    description: 'Kartu pintar NFC dan QR Code yang mengarahkan pelanggan langsung ke halaman Google Review bisnis Anda.',
  }

  return c.render(
    <PublicShell
      title={`${name} — Kartu NFC & QR untuk Google Review`}
      description="Kartu pintar NFC dan QR Code yang mengarahkan pelanggan langsung ke halaman Google Review bisnis Anda. Kelola banyak bisnis dari satu dashboard."
      jsonLd={organizationJsonLd}
    >
      <main id="main">
        <section class="hero">
          <div class="hero-copy">
            <p class="eyebrow">NFC + QR Smart Card</p>
            <h1>Satu tap NFC atau scan QR, ulasan Google datang sendiri.</h1>
            <p class="lede">Pelanggan cukup tap kartu NFC atau scan QR Code, langsung diarahkan ke halaman Google Review bisnis Anda — tidak perlu diminta atau diingatkan berulang.</p>
            <div class="hero-actions">
              <a class="cta-primary" href="/pesan">Pesan Kartu {name}</a>
              <a class="cta-ghost" href="#cara-kerja">Lihat cara kerjanya</a>
            </div>
            <ul class="hero-facts">
              <li>Tap NFC atau scan QR</li>
              <li>Tanpa aplikasi</li>
              <li>Dashboard kelola</li>
            </ul>
          </div>

          <div class="hero-visual" aria-hidden="true">
            <div class="print-card">
              <p class="print-card-name">Kedai Kopi Senja</p>
              <p class="print-card-tagline">Bagaimana pengalaman Anda hari ini?</p>
              <div class="qr-mock">
                <svg viewBox="0 0 29 29" xmlns="http://www.w3.org/2000/svg">
                  <rect width="29" height="29" fill="#ffffff" />
                  <g fill="#0f172a">
                    <rect x="0" y="0" width="7" height="7" /><rect x="1.5" y="1.5" width="4" height="4" fill="#ffffff" /><rect x="3" y="3" width="1" height="1" />
                    <rect x="22" y="0" width="7" height="7" /><rect x="23.5" y="1.5" width="4" height="4" fill="#ffffff" /><rect x="25" y="3" width="1" height="1" />
                    <rect x="0" y="22" width="7" height="7" /><rect x="1.5" y="23.5" width="4" height="4" fill="#ffffff" /><rect x="3" y="25" width="1" height="1" />
                    <rect x="9" y="1" width="1" height="1" /><rect x="11" y="1" width="1" height="1" /><rect x="14" y="2" width="2" height="1" /><rect x="18" y="1" width="1" height="1" />
                    <rect x="9" y="9" width="2" height="2" /><rect x="13" y="9" width="1" height="3" /><rect x="16" y="10" width="2" height="1" /><rect x="20" y="9" width="1" height="2" />
                    <rect x="9" y="13" width="1" height="1" /><rect x="12" y="13" width="2" height="2" /><rect x="17" y="13" width="1" height="1" /><rect x="19" y="14" width="2" height="2" />
                    <rect x="9" y="16" width="3" height="1" /><rect x="14" y="16" width="1" height="2" /><rect x="18" y="17" width="2" height="1" /><rect x="9" y="19" width="1" height="1" />
                    <rect x="11" y="20" width="2" height="1" /><rect x="15" y="19" width="1" height="2" /><rect x="20" y="20" width="1" height="1" /><rect x="9" y="23" width="1" height="2" />
                    <rect x="12" y="24" width="2" height="1" /><rect x="16" y="23" width="2" height="1" /><rect x="20" y="24" width="1" height="2" /><rect x="23" y="9" width="1" height="1" />
                    <rect x="25" y="10" width="2" height="1" /><rect x="23" y="13" width="2" height="2" /><rect x="27" y="13" width="1" height="1" /><rect x="24" y="17" width="1" height="2" />
                    <rect x="27" y="18" width="1" height="1" /><rect x="23" y="21" width="2" height="1" /><rect x="26" y="22" width="2" height="2" />
                  </g>
                </svg>
              </div>
              <p class="nfc-badge">NFC</p>
              <p class="print-card-stars">★★★★★</p>
              <p class="print-card-cta">Tap atau scan &amp; beri rating</p>
            </div>
          </div>
        </section>

        <section class="steps" id="cara-kerja">
          <p class="eyebrow eyebrow-dark">Cara kerja</p>
          <h2>Tiga langkah, selesai dalam semenit</h2>
          <ol>
            {steps.map((step) => (
              <li>
                <span class="step-number">{step.n}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section class="features" id="fitur">
          <p class="eyebrow eyebrow-dark">Fitur</p>
          <h2>Satu kartu, banyak kemudahan</h2>
          <div class="feature-grid">
            {features.map((feature, index) => (
              <div class="feature-card">
                <span class="feature-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section class="categories">
          <p class="eyebrow eyebrow-dark">Kategori bisnis</p>
          <h2>Cocok untuk berbagai bisnis lokal</h2>
          <p class="categories-sub">Dari kafe hingga klinik, setiap bisnis yang melayani pelanggan tatap muka bisa memanfaatkan kartu {name}.</p>
          <div class="category-grid">
            {categories.map((category, index) => (
              <div class="category-card">
                <span class="category-marker" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span class="category-label">{category}</span>
              </div>
            ))}
          </div>
        </section>

        <section class="final-cta">
          <h2>Siap kumpulkan lebih banyak ulasan Google?</h2>
          <p>Pesan kartu NFC + QR {name} untuk bisnis Anda hari ini.</p>
          <a class="cta-primary" href="/pesan">Pesan Kartu Sekarang</a>
        </section>
      </main>
    </PublicShell>
  )
}
