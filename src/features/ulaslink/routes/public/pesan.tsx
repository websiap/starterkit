import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicShell } from '@/features/ulaslink/public/Shell'
import { cardShop, rupiah } from '@/features/ulaslink/public/shops'

export const GET: Handler<Env> = (c) => {
  const shop = cardShop(c.get('publicSettings'))
  if (!shop) return c.notFound()
  const { shops, price } = shop
  const name = siteTitle(c.get('publicSettings'))
  const amount = rupiah(price)
  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `Kartu ${name} NFC + QR`,
    description: 'Kartu NFC dan QR Code untuk mengarahkan pelanggan ke halaman Google Review bisnis.',
    brand: { '@type': 'Brand', name },
    // An offer needs an amount: a price text that is not one (or none) leaves it out.
    ...(amount && { offers: { '@type': 'Offer', price: amount, priceCurrency: 'IDR', availability: 'https://schema.org/InStock', url: shops[0]!.href } }),
  }

  return c.render(
    <PublicShell
      title={`Pesan Kartu ${name}`}
      description={`Pesan kartu ${name} dengan NFC dan QR Code untuk mengarahkan pelanggan ke Google Review bisnis Anda.`}
      jsonLd={productJsonLd}
    >
      <main id="main">
        <section class="order-hero">
          <p class="eyebrow eyebrow-dark">Pesan {name}</p>
          <h1>Pesan Kartu {name}</h1>
          <p class="order-intro">{name} adalah kartu NFC + QR untuk membantu pelanggan mengakses halaman Google Review bisnis Anda.</p>
          {price && <p class="order-price"><span>Mulai dari</span> {price}<small>per kartu</small></p>}
        </section>

        <section class="order-section">
          <p class="eyebrow eyebrow-dark">Isi kartu</p>
          <h2>Yang Anda dapatkan</h2>
          <div class="order-benefits">
            <article class="order-benefit">
              <span class="feature-index" aria-hidden="true">01</span>
              <h3>NFC + QR dalam satu kartu</h3>
              <p>Dua cara akses praktis untuk pelanggan.</p>
            </article>
            <article class="order-benefit">
              <span class="feature-index" aria-hidden="true">02</span>
              <h3>Desain siap pakai</h3>
              <p>Satu desain profesional tanpa kustom logo atau desain.</p>
            </article>
            <article class="order-benefit">
              <span class="feature-index" aria-hidden="true">03</span>
              <h3>Aktivasi mandiri</h3>
              <p>Aktifkan sendiri dengan memindai QR Code pada kartu.</p>
            </article>
            <article class="order-benefit">
              <span class="feature-index" aria-hidden="true">04</span>
              <h3>Dashboard pengelolaan</h3>
              <p>Kelola bisnis dan tujuan review dari satu dashboard.</p>
            </article>
          </div>
        </section>

        <section class="order-section order-arrival">
          <p class="eyebrow eyebrow-dark">Setelah kartu tiba</p>
          <h2>Scan, isi, lalu aktif</h2>
          <p>Scan QR Code pada kartu, isi data bisnis, lalu kartu siap digunakan.</p>
          <a class="cta-ghost" href="/faq">Pelajari cara kerja</a>
        </section>

        <section class="order-section order-marketplaces">
          <p class="eyebrow eyebrow-dark">Pilih marketplace</p>
          <h2>Beli kartu Anda</h2>
          <div class="marketplace-grid">
            {shops.map((marketplace, index) => (
              <article class="marketplace-card">
                <span class="category-marker" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <h3>{marketplace.name}</h3>
                {price && <p>{price} per kartu.</p>}
                <a class="cta-primary marketplace-cta" href={marketplace.href} target="_blank" rel="noopener noreferrer">
                  Beli di {marketplace.name}
                </a>
              </article>
            ))}
          </div>
          <p class="marketplace-note">Pembelian dan pengiriman diproses oleh marketplace pilihan Anda.</p>
        </section>
      </main>
    </PublicShell>
  )
}
