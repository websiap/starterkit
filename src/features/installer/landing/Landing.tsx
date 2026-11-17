import { createElement } from 'hono/jsx'
import type { Offer } from '../contract'
import { APP_ICONS, DEFAULT_ICON, isAppIcon } from '../icons'

// The landing page at `/` (server-rendered, styles in landing.css). Its one bold element is the route diagram in the
// hero: the data path runs from the visitor to their own Cloudflare account, and the installer stands outside it.

export type LandingProps = {
  title: string
  apps: Offer[]
  signedIn: boolean
  signupOpen: boolean
}

function Icon({ icon, size = 24 }: { icon: string; size?: number }) {
  const { node } = APP_ICONS[isAppIcon(icon) ? icon : DEFAULT_ICON]
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {node.map(([tag, { key: _key, ...attributes }]) => createElement(tag, attributes))}
  </svg>
}

/**
 * Pulls a comma or full stop back toward the word before it. Plus Jakarta Sans sets them with a wide left side
 * bearing (about 0.11em), which reads as a stray space at heading sizes.
 */
function tight(text: string) {
  return text.split(/([,.])/).map(part => part === ',' || part === '.' ? <span class="punct">{part}</span> : part)
}

/** Where "Pasang" leads: the installer with the app chosen, through the login page for a visitor. */
const installHref = (usecase: string, signedIn: boolean) => {
  const target = `/app/pasang?app=${encodeURIComponent(usecase)}`
  return signedIn ? target : `/login?next=${encodeURIComponent(target)}`
}

function Route() {
  return <figure class="route" aria-labelledby="route-caption">
    <div class="route-installer">
      <span class="node node-quiet">Pasang Aplikasi</span>
      <span class="wire wire-dashed" aria-hidden="true" />
      <span class="wire-label">mengirim aplikasi saat dipasang, lalu tidak terlibat lagi</span>
    </div>
    <div class="route-you">
      <span class="node">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></svg>
        Anda dan pelanggan Anda
      </span>
      <span class="wire wire-data" aria-hidden="true"><span class="pulse" /></span>
      <span class="wire-label wire-label-data">semua data lewat jalur ini</span>
    </div>
    <div class="house">
      <div class="house-roof" aria-hidden="true" />
      <div class="house-body">
        <p class="house-name">Akun Cloudflare Anda</p>
        <ul class="house-rooms">
          <li><Icon icon="store" size={18} />Aplikasi Anda</li>
          <li><Icon icon="users" size={18} />Data pelanggan</li>
          <li><Icon icon="banknote" size={18} />Transaksi</li>
          <li><Icon icon="clipboard-list" size={18} />Catatan dan berkas</li>
        </ul>
        <p class="house-key">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4" /><path d="m21 2-9.6 9.6" /><circle cx="7.5" cy="15.5" r="5.5" /></svg>
          Kuncinya di tangan Anda
        </p>
      </div>
    </div>
    <figcaption id="route-caption" class="sr-only">Data mengalir langsung antara Anda dan akun Cloudflare Anda. Pasang Aplikasi hanya mengirim aplikasinya saat dipasang.</figcaption>
  </figure>
}

function AppCard({ app, signedIn }: { app: Offer; signedIn: boolean }) {
  return <li class={`app${app.featured ? ' app-featured' : ''}`}>
    {app.screenshot
      ? <img class="app-shot" src={app.screenshot} alt={`Tampilan ${app.title}`} loading="lazy" width="640" height="400" />
      : <div class="app-shot app-shot-icon"><Icon icon={app.icon} size={44} /></div>}
    <div class="app-body">
      <h3 class="app-title"><span class="app-icon"><Icon icon={app.icon} size={20} /></span>{app.title}</h3>
      {app.description && <p class="app-text">{app.description}</p>}
      <p class="app-meta">Versi {app.version}{app.r2Buckets.length ? '. Menyimpan berkas di R2.' : ''}</p>
      <a class="button button-small" href={installHref(app.usecase, signedIn)}>Pasang {app.title}</a>
    </div>
  </li>
}

const FAQ: [string, string][] = [
  ['Berapa biayanya?', 'Memasang lewat situs ini gratis. Aplikasi berjalan di paket gratis Cloudflare Workers, yang cukup untuk usaha kecil dan komunitas. Di paket gratis Cloudflare tidak menagih apa pun: bila kuota harian habis, aplikasi berhenti melayani sampai kuota pulih keesokan harinya, atau sampai Anda beralih ke paket berbayar.'],
  ['Perlu kartu kredit?', 'Tidak untuk akun Cloudflare gratis. Aplikasi yang menyimpan berkas, seperti foto atau lampiran, memakai penyimpanan R2. R2 punya kuota gratis, tetapi Cloudflare meminta metode pembayaran sebelum mengaktifkannya. Kartu aplikasi di atas menyebutkan bila aplikasinya memakai R2.'],
  ['Saya belum punya akun Cloudflare.', 'Buat gratis di cloudflare.com dengan email. Tidak perlu punya domain: aplikasi mendapat alamat seperti toko.nama-akun.workers.dev, dan Anda bisa memasang domain sendiri nanti.'],
  ['Siapa yang bisa melihat data aplikasi saya?', 'Anda, dan orang yang Anda beri akses ke aplikasi atau ke akun Cloudflare Anda. Kami tidak bisa: kami tidak menyimpan token akun Cloudflare Anda, dan aplikasinya tidak pernah mengirim data ke kami.'],
  ['Bagaimana memperbarui aplikasi?', 'Saat versi baru tersedia, halaman Aplikasi saya menampilkan tombol Perbarui beserta catatan perubahannya. Akun, data, dan pengaturan tetap. Bila versi baru mengubah struktur database, Anda diminta membuat backup dulu.'],
  ['Bagaimana kalau situs ini berhenti beroperasi?', 'Aplikasi Anda tetap berjalan, karena ia ada di akun Anda. Kit pemulihan, yang tersimpan di akun Cloudflare Anda atau yang Anda unduh, berisi semua yang dibutuhkan untuk memasangnya ulang dengan wrangler.'],
]

export function Landing({ title, apps, signedIn, signupOpen }: LandingProps) {
  const start = signedIn ? { href: '/app/pasang', label: 'Pasang aplikasi' } : signupOpen ? { href: '/signup', label: 'Daftar gratis' } : { href: '/login', label: 'Masuk' }
  return <div class="lp">
    <a class="skip" href="#isi">Lewati ke isi</a>
    <header class="bar">
      <a class="mark" href="/" aria-label={`${title}, beranda`}>
        <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path d="M4 15 16 5l12 10v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" fill="#1E2A5E" /><circle cx="16" cy="19" r="3.2" fill="#E9A23B" /><path d="M16 21.5v3.5" stroke="#E9A23B" stroke-width="2.4" stroke-linecap="round" /></svg>
        {title}
      </a>
      <nav class="bar-nav" aria-label="Navigasi utama">
        <a href="#aplikasi">Aplikasi</a>
        <a href="#cara-kerja">Cara kerja</a>
        <a href="#tanya-jawab">Tanya jawab</a>
      </nav>
      <div class="bar-account">
        {signedIn
          ? <a class="button button-small" href="/app">Aplikasi saya</a>
          : <>
            <a class="bar-login" href="/login">Masuk</a>
            {signupOpen && <a class="button button-small" href="/signup">Daftar</a>}
          </>}
      </div>
    </header>

    <main id="isi">
      <section class="hero">
        <div class="hero-text">
          <h1>{tight('Aplikasi web untuk usaha Anda, berjalan di akun Anda sendiri.')}</h1>
          <p class="lede">Pilih aplikasi, hubungkan akun Cloudflare gratis Anda, dan beberapa menit kemudian aplikasinya sudah bisa dibuka dari mana saja. Data pelanggan, transaksi, dan catatan Anda tersimpan di akun Anda, bukan di server kami.</p>
          <div class="actions">
            <a class="button" href={start.href}>{start.label}</a>
            <a class="button button-quiet" href="#aplikasi">Lihat aplikasi</a>
          </div>
        </div>
        <Route />
      </section>

      <section id="aplikasi" class="section" aria-labelledby="aplikasi-judul">
        <div class="section-head">
          <h2 id="aplikasi-judul">Aplikasi yang bisa Anda pasang</h2>
          <p>Setiap aplikasi dipasang terpisah, dengan alamat dan admin sendiri. Anda bisa memasang lebih dari satu.</p>
        </div>
        {apps.length
          ? <ul class="apps">{apps.map(app => <AppCard app={app} signedIn={signedIn} />)}</ul>
          : <p class="empty">Aplikasi pertama sedang disiapkan. Daftar sekarang, dan aplikasinya muncul di sini begitu siap dipasang.</p>}
      </section>

      <section id="cara-kerja" class="section" aria-labelledby="cara-judul">
        <div class="section-head">
          <h2 id="cara-judul">Tiga langkah, tanpa server sewaan</h2>
        </div>
        <ol class="steps">
          <li>
            <h3>Buat akun di sini</h3>
            <p>Akun ini mencatat aplikasi yang Anda pasang, supaya mudah dibuka dan diperbarui. Cukup nama pengguna dan kata sandi.</p>
          </li>
          <li>
            <h3>Hubungkan akun Cloudflare</h3>
            <p>Masuk ke Cloudflare dan beri izin memasang aplikasi. Izin itu berlaku satu jam, hanya di tab browser Anda, dan tidak kami simpan.</p>
          </li>
          <li>
            <h3>{tight('Pilih aplikasi, lalu pasang')}</h3>
            <p>Installer mengunggah aplikasinya ke akun Anda dan memberi alamatnya. Anda menjadi admin pertamanya.</p>
          </li>
        </ol>
      </section>

      <section class="section ledger-section" aria-labelledby="data-judul">
        <div class="section-head">
          <h2 id="data-judul">Data Anda tinggal di akun Anda</h2>
          <p>Aplikasi berjalan di Cloudflare atas nama Anda. Kami hanya membantu memasangnya, jadi kami tidak memegang apa pun yang bisa membuka aplikasi atau datanya.</p>
        </div>
        <div class="ledger">
          <div class="ledger-col">
            <h3>Yang kami catat</h3>
            <ul>
              <li>Nama pengguna dan kata sandi Anda di situs ini, kata sandinya dalam bentuk teracak.</li>
              <li>Nama, versi, dan alamat aplikasi yang Anda pasang, supaya bisa ditampilkan di Aplikasi saya.</li>
            </ul>
          </div>
          <div class="ledger-col ledger-never">
            <h3>Yang tidak pernah kami simpan</h3>
            <ul>
              <li>Token atau kata sandi akun Cloudflare Anda.</li>
              <li>Rahasia aplikasi. Kit pemulihannya tersimpan di akun Cloudflare Anda sendiri.</li>
              <li>Isi aplikasi Anda: pelanggan, transaksi, berkas, dan catatan.</li>
            </ul>
          </div>
        </div>
      </section>

      <section id="tanya-jawab" class="section" aria-labelledby="faq-judul">
        <div class="section-head">
          <h2 id="faq-judul">Tanya jawab</h2>
        </div>
        <div class="faq">
          {FAQ.map(([question, answer]) => <details>
            <summary><span>{tight(question)}</span></summary>
            <p>{answer}</p>
          </details>)}
        </div>
      </section>

      <section class="closing" aria-labelledby="closing-judul">
        <h2 id="closing-judul">{tight('Mulai dengan satu aplikasi.')}</h2>
        <p>Gratis untuk dipasang, dan tetap milik Anda.</p>
        <a class="button button-on-dark" href={start.href}>{start.label}</a>
      </section>
    </main>

    <footer class="foot">
      <p>{title}. Setiap aplikasi berjalan di akun Cloudflare pemiliknya.</p>
      <a href={signedIn ? '/app' : '/login'}>{signedIn ? 'Aplikasi saya' : 'Masuk'}</a>
    </footer>
  </div>
}
