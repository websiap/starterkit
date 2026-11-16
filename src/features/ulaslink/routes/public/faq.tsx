import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { PublicShell } from '@/features/ulaslink/public/Shell'

const faqs = [
  { q: 'Apa itu UlasLink?', a: 'UlasLink adalah kartu pintar berbasis NFC dan QR Code yang membantu pelanggan mengakses halaman Google Review bisnis Anda dengan lebih mudah. Pelanggan cukup tap NFC atau scan QR Code.' },
  { q: 'Bagaimana cara kerja UlasLink?', a: 'Setiap kartu memiliki alamat unik. Ketika kartu ditap dengan smartphone NFC atau QR Code-nya dipindai, pelanggan diarahkan langsung ke halaman Google Review bisnis Anda.' },
  { q: 'Apakah kartu menggunakan NFC?', a: 'Ya. Kartu UlasLink menggunakan chip NFC sehingga pelanggan dapat mengakses halaman review hanya dengan menempelkan smartphone yang kompatibel.' },
  { q: 'Apakah juga bisa pakai QR Code?', a: 'Ya. Selain NFC, kartu juga dilengkapi QR Code sebagai alternatif. Pelanggan yang tidak mendukung NFC dapat scan QR Code dengan kamera smartphone.' },
  { q: 'Apakah saya perlu mencari Google Place ID sendiri?', a: 'Tidak. Saat aktivasi, gunakan kolom pencarian nama bisnis. Setelah dipilih, nama dan link ulasan terisi otomatis; input manual juga tersedia.' },
  { q: 'Bagaimana proses aktivasi kartu?', a: 'Setelah kartu dipesan, scan QR Code pada kartu lalu isi nama bisnis, link Google Review, kontak WhatsApp, dan website opsional. Setelah selesai, kartu langsung aktif dan siap digunakan.' },
  { q: 'Apakah satu kartu untuk satu bisnis?', a: 'Ya. Setiap kartu dikonfigurasi untuk satu bisnis atau lokasi yang ditentukan saat aktivasi.' },
  { q: 'Apakah bisa custom desain atau logo?', a: 'Tidak. Kartu dikirim dengan satu desain siap pakai yang profesional; link tujuan dan data bisnis dapat diubah melalui dashboard kapan saja.' },
  { q: 'Bagaimana cara memesan kartu UlasLink?', a: 'Pilih Tokopedia atau Shopee di halaman Pesan Kartu, lalu selesaikan pembelian di marketplace pilihan Anda.' },
  { q: 'Apakah semua pengguna bisa menjadi reseller?', a: 'Tidak. Akun reseller dibuat oleh admin dan dapat digunakan untuk mengelola bisnis yang ditugaskan kepada Anda.' },
  { q: 'Apakah ada dashboard untuk mengelola bisnis?', a: 'Ya. Dashboard digunakan untuk mengelola bisnis, QR Code, dan tujuan review; masukan dengan rating rendah langsung diteruskan ke WhatsApp pemilik.' },
  { q: 'Apakah UlasLink sesuai kebijakan Google?', a: 'Secara default, semua pelanggan diarahkan ke Google tanpa membedakan rating. Jangan gunakan penyaringan rating untuk hanya mengarahkan ulasan positif ke Google karena itu melanggar kebijakan Google Business Profile.' },
]

export const GET: Handler<Env> = (c) => {
  const origin = new URL(c.req.url).origin
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  }

  return c.render(
    <PublicShell
      title="FAQ — UlasLink"
      description="Pertanyaan umum tentang UlasLink — kartu pintar NFC dan QR Code untuk Google Review bisnis Anda."
      canonicalUrl={`${origin}/faq`}
      jsonLd={faqJsonLd}
    >
      <main id="main">
        <section class="faq-hero">
          <p class="eyebrow">Bantuan</p>
          <h1>Pertanyaan Umum</h1>
          <p class="faq-sub">Hal-hal yang sering ditanyakan tentang UlasLink dan cara kerjanya.</p>
        </section>

        <section class="faq-list">
          {faqs.map((item) => (
            <details class="faq-item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </section>

        <section class="faq-cta">
          <h2>Mau mulai pakai UlasLink?</h2>
          <p>Pesan kartu Anda sekarang dan mulai kumpulkan ulasan Google dari pelanggan.</p>
          <a class="cta-primary" href="/pesan">Pesan Kartu UlasLink</a>
        </section>
      </main>
    </PublicShell>
  )
}
