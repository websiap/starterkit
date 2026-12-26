import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { PublicShell } from '@/features/ulaslink/public/Shell'
import { cardShop } from '@/features/ulaslink/public/shops'

type Faq = { q: string; a: string }

/** While no shop is filled in: how the app works, without offering a card, a chip, or delivery. */
const plainFaqs = (name: string): Faq[] => [
  { q: `Apa itu ${name}?`, a: `${name} membawa pelanggan langsung ke halaman ulasan Google sebuah usaha, lewat kode QR atau stiker NFC.` },
  { q: 'Bagaimana cara kerjanya?', a: 'Pelanggan memindai kode QR dengan kamera HP, atau menempelkan HP ke stiker NFC. Halaman ulasan Google usaha itu langsung terbuka.' },
  { q: 'Apakah pelanggan perlu memasang aplikasi?', a: 'Tidak. Cukup kamera HP. Untuk stiker NFC, HP pelanggan harus mendukung NFC.' },
  { q: 'Bagaimana cara mendapat akun?', a: 'Akun dibuat oleh pengelola situs ini. Mintalah tautan undangan kepadanya, lalu buat kata sandi Anda sendiri.' },
  { q: 'Bagaimana cara menghubungkan kode QR yang masih kosong?', a: 'Masuk ke akun Anda, pindai kode QR itu, lalu isi nama usaha, link ulasan Google, dan nomor WhatsApp.' },
  { q: 'Apakah tujuan kode QR bisa diganti?', a: 'Bisa, kapan saja, tanpa mencetak ulang kodenya. Masuk ke akun Anda, buka usahanya, lalu ganti link ulasannya.' },
  { q: `Apakah ${name} sesuai kebijakan Google?`, a: 'Secara default, semua pelanggan diarahkan ke Google tanpa membedakan rating. Jangan gunakan penyaringan rating untuk hanya mengarahkan ulasan positif ke Google karena itu melanggar kebijakan Google Business Profile.' },
]

const cardFaqs = (name: string, shops: string): Faq[] => [
  { q: `Apa itu ${name}?`, a: `${name} adalah kartu pintar berbasis NFC dan QR Code yang membantu pelanggan mengakses halaman Google Review bisnis Anda dengan lebih mudah. Pelanggan cukup tap NFC atau scan QR Code.` },
  { q: `Bagaimana cara kerja ${name}?`, a: 'Setiap kartu memiliki alamat unik. Ketika kartu ditap dengan smartphone NFC atau QR Code-nya dipindai, pelanggan diarahkan langsung ke halaman Google Review bisnis Anda.' },
  { q: 'Apakah kartu menggunakan NFC?', a: `Ya. Kartu ${name} menggunakan chip NFC sehingga pelanggan dapat mengakses halaman review hanya dengan menempelkan smartphone yang kompatibel.` },
  { q: 'Apakah juga bisa pakai QR Code?', a: 'Ya. Selain NFC, kartu juga dilengkapi QR Code sebagai alternatif. Pelanggan yang tidak mendukung NFC dapat scan QR Code dengan kamera smartphone.' },
  { q: 'Apakah saya perlu mencari Google Place ID sendiri?', a: 'Tidak. Saat aktivasi, gunakan kolom pencarian nama bisnis. Setelah dipilih, nama dan link ulasan terisi otomatis; input manual juga tersedia.' },
  { q: 'Bagaimana proses aktivasi kartu?', a: 'Setelah kartu dipesan, scan QR Code pada kartu lalu isi nama bisnis, link Google Review, kontak WhatsApp, dan website opsional. Setelah selesai, kartu langsung aktif dan siap digunakan.' },
  { q: 'Apakah satu kartu untuk satu bisnis?', a: 'Ya. Setiap kartu dikonfigurasi untuk satu bisnis atau lokasi yang ditentukan saat aktivasi.' },
  { q: 'Apakah bisa custom desain atau logo?', a: 'Tidak. Kartu dikirim dengan satu desain siap pakai yang profesional; link tujuan dan data bisnis dapat diubah melalui dashboard kapan saja.' },
  { q: `Bagaimana cara memesan kartu ${name}?`, a: `Pilih ${shops} di halaman Pesan Kartu, lalu selesaikan pembelian di marketplace pilihan Anda.` },
  { q: 'Apakah semua pengguna bisa menjadi reseller?', a: 'Tidak. Akun reseller dibuat oleh admin dan dapat digunakan untuk mengelola bisnis yang ditugaskan kepada Anda.' },
  { q: 'Apakah ada dashboard untuk mengelola bisnis?', a: 'Ya. Dashboard digunakan untuk mengelola bisnis, QR Code, dan tujuan review; masukan dengan rating rendah langsung diteruskan ke WhatsApp pemilik.' },
  { q: `Apakah ${name} sesuai kebijakan Google?`, a: 'Secara default, semua pelanggan diarahkan ke Google tanpa membedakan rating. Jangan gunakan penyaringan rating untuk hanya mengarahkan ulasan positif ke Google karena itu melanggar kebijakan Google Business Profile.' },
]

export const GET: Handler<Env> = (c) => {
  const name = siteTitle(c.get('publicSettings'))
  const shop = cardShop(c.get('publicSettings'))
  const faqs = shop ? cardFaqs(name, shop.shops.map(item => item.name).join(' atau ')) : plainFaqs(name)
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  }

  return c.render(
    <PublicShell
      title={`FAQ — ${name}`}
      description={shop ? `Pertanyaan umum tentang ${name} — kartu pintar NFC dan QR Code untuk Google Review bisnis Anda.` : `Pertanyaan umum tentang ${name} dan cara kerjanya.`}
      jsonLd={faqJsonLd}
    >
      <main id="main">
        <section class="faq-hero">
          <p class="eyebrow">Bantuan</p>
          <h1>Pertanyaan Umum</h1>
          <p class="faq-sub">Hal-hal yang sering ditanyakan tentang {name} dan cara kerjanya.</p>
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
          {shop ? <>
            <h2>Mau mulai pakai {name}?</h2>
            <p>Pesan kartu Anda sekarang dan mulai kumpulkan ulasan Google dari pelanggan.</p>
            <a class="cta-primary" href="/pesan">Pesan Kartu {name}</a>
          </> : <>
            <h2>Sudah punya akun?</h2>
            <p>Masuk untuk mengelola usaha dan kode QR Anda.</p>
            <a class="cta-primary" href="/login">Masuk</a>
          </>}
        </section>
      </main>
    </PublicShell>
  )
}
