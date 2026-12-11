import { createElement } from 'hono/jsx'
import { APP_CATEGORIES, type AppCategory, type Offer } from '../contract'
import { APP_ICONS, DEFAULT_ICON, isAppIcon } from '../icons'
import { GLYPHS } from './glyphs'

// The landing page at `/` (server-rendered, styles in landing.css). It sells ease first: the hero shows apps already
// running on a phone at their owners' addresses. Ownership of the data is the difference from a usual online app, and
// gets its own section further down for the visitors who doubt.

export type LandingProps = {
  title: string
  apps: Offer[]
  /** The category chosen with `?kategori=`, or null for all. */
  category: AppCategory | null
  signedIn: boolean
  signupOpen: boolean
}

function Icon({ icon, size = 24 }: { icon: string; size?: number }) {
  const { node } = APP_ICONS[isAppIcon(icon) ? icon : DEFAULT_ICON]
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {node.map(([tag, { key: _key, ...attributes }]) => createElement(tag, attributes))}
  </svg>
}

function Glyph({ name, size = 20 }: { name: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {(GLYPHS[name] ?? []).map(([tag, { key: _key, ...attributes }]) => createElement(tag, attributes))}
  </svg>
}

/**
 * Pulls a comma or full stop back toward the word before it. Plus Jakarta Sans sets them with a wide left side
 * bearing (about 0.11em), which reads as a stray space at heading sizes.
 */
function tight(text: string) {
  return text.split(/([,.])/).map(part => part === ',' || part === '.' ? <span class="punct">{part}</span> : part)
}

const CATEGORY_ICONS: Record<AppCategory, string> = { keluarga: 'house', pribadi: 'user', usaha: 'store', komunitas: 'users', pendidikan: 'graduation-cap' }

/** Where "Pasang" leads: the installer with the app chosen, through the login page for a visitor. */
const installHref = (usecase: string, signedIn: boolean) => {
  const target = `/app/pasang?app=${encodeURIComponent(usecase)}`
  return signedIn ? target : `/login?next=${encodeURIComponent(target)}`
}

/** One row of a sample app in the hero's phones. */
type SampleRow = { icon: string; tone: string; title: string; meta: string; side?: string }

function Phone({ className, address, name, sub, rows, total, back }: { className: string; address: string; name: string; sub: string; rows: SampleRow[]; total?: [string, string]; back?: boolean }) {
  return <div class={`phone ${className}`}>
    <div class="phone-screen">
      <div class="phone-status" aria-hidden="true"><span>09.41</span>{!back && <span>4G</span>}</div>
      <div class="phone-browser" aria-hidden="true">
        <p class="phone-address"><Glyph name="lock" size={12} /><span>{address}</span></p>
        {!back && <span class="phone-tabs">2</span>}
        {!back && <span class="phone-menu" />}
      </div>
      <p class="phone-app">{name}<small>{sub}</small></p>
      {total && <p class="phone-total"><small>{total[0]}</small>{total[1]}</p>}
      <ul class="phone-rows">
        {rows.map(row => <li>
          <span class={`phone-icon tone-${row.tone}`}><Glyph name={row.icon} size={16} /></span>
          <span class="phone-text"><b>{row.title}</b>{row.meta}</span>
          {row.side && <span class="phone-side">{row.side}</span>}
        </li>)}
      </ul>
    </div>
  </div>
}

/** The hero's picture: two sample apps open in a phone's browser, each at its owner's own address (a web app, not one
 * from an app store). */
function Phones() {
  return <figure class="phones" aria-labelledby="phones-caption">
    <Phone className="phone-back" back address="warung-bu-sri.workers.dev" name="Kasir Warung" sub="Hari ini" total={['Penjualan', 'Rp 1.284.000']}
      rows={[{ icon: 'shopping-basket', tone: 'kunyit', title: 'Beras 5 kg', meta: '2 × Rp 72.000' }]} />
    <Phone className="phone-front" address="keluarga-santoso.workers.dev" name="Catatan Keluarga" sub="4 anggota" rows={[
      { icon: 'syringe', tone: 'merah', title: 'Imunisasi Aisyah', meta: 'Puskesmas Sukamaju', side: '24 Nov' },
      { icon: 'pill', tone: 'kunyit', title: 'Obat Ayah', meta: '2 × sehari', side: 'Rutin' },
      { icon: 'file-text', tone: 'nila', title: 'KK, BPJS, akta', meta: '6 berkas' },
      { icon: 'cake', tone: 'daun', title: 'Ulang tahun Nenek', meta: 'Di rumah Bude', side: '3 Des' },
    ]} />
    <p class="phones-tag"><b>Di akun keluarga Santoso</b>Tidak ada salinan di server lain.</p>
    <figcaption id="phones-caption" class="phones-caption">Contoh aplikasi yang sudah dipasang, dibuka di browser HP.</figcaption>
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
      <p class="app-meta">Versi {app.version}{app.r2Buckets.length || app.vectorize?.length ? '.' : ''}{app.r2Buckets.length ? ' Menyimpan berkas di R2.' : ''}{app.vectorize?.length ? ' Memakai pencarian Vectorize.' : ''}</p>
      <a class="button button-small" href={installHref(app.usecase, signedIn)}>Pasang {app.title}</a>
    </div>
  </li>
}

const FAQ: [string, string][] = [
  ['Apakah ini aplikasi Android? Perlu diunduh?', 'Bukan, dan tidak perlu. Ini aplikasi web: dibuka lewat browser seperti Chrome atau Safari, dengan alamatnya sendiri, seperti membuka website. Bisa di HP Android, iPhone, tablet, maupun laptop, tanpa Play Store atau App Store.'],
  ['Aplikasinya berjalan di mana?', 'Di akun Cloudflare Anda. Cloudflare adalah perusahaan infrastruktur internet yang menjalankan aplikasi Anda 24 jam dan menyimpan datanya. Akunnya milik Anda, dan paket gratisnya cukup untuk pemakaian keluarga, usaha kecil, dan komunitas.'],
  ['Apakah saya perlu bisa coding?', 'Tidak. Anda membuat akun di sini, menghubungkan akun Cloudflare, lalu menekan Pasang. Semua langkah teknisnya dikerjakan oleh halaman ini.'],
  ['Berapa biayanya?', 'Memasang lewat situs ini gratis. Aplikasi berjalan di paket gratis Cloudflare Workers, yang cukup untuk keluarga, usaha kecil, dan komunitas. Di paket gratis Cloudflare tidak menagih apa pun: bila kuota harian habis, aplikasi berhenti melayani sampai kuota pulih keesokan harinya, atau sampai Anda beralih ke paket berbayar.'],
  ['Perlu kartu kredit?', 'Tidak untuk akun Cloudflare gratis. Aplikasi yang menyimpan berkas, seperti foto atau lampiran, memakai penyimpanan R2. R2 punya kuota gratis, tetapi Cloudflare meminta metode pembayaran sebelum mengaktifkannya. Kartu aplikasi di atas menyebutkan bila aplikasinya memakai R2.'],
  ['Saya belum punya akun Cloudflare.', 'Buat gratis di cloudflare.com dengan email. Tidak perlu punya domain: aplikasi mendapat alamat seperti keluarga.nama-akun.workers.dev, dan Anda bisa memasang domain sendiri nanti.'],
  ['Bagaimana memperbarui aplikasi?', 'Saat versi baru tersedia, halaman Aplikasi saya menampilkan tombol Perbarui beserta catatan perubahannya. Akun, data, dan pengaturan tetap. Bila versi baru mengubah struktur database, Anda diminta membuat backup dulu.'],
  ['Siapa yang bisa melihat data aplikasi saya?', 'Anda, dan orang yang Anda beri akses ke aplikasi atau ke akun Cloudflare Anda. Kami tidak bisa: kami tidak bisa membaca token akun Cloudflare Anda (bila Anda menyinkronkannya ke perangkat lain, token dienkripsi di browser Anda dengan sandi yang hanya Anda tahu), dan aplikasinya tidak pernah mengirim data ke kami.'],
  ['Bagaimana kalau situs ini berhenti beroperasi?', 'Aplikasi Anda tetap berjalan, karena ia ada di akun Anda. Kit pemulihan, yang tersimpan di akun Cloudflare Anda atau yang Anda unduh, berisi semua yang dibutuhkan untuk memasangnya ulang dengan wrangler.'],
]

/** What the visitor gets, beside the install itself. */
const GAINS: [string, string, string][] = [
  ['globe', 'Alamat sendiri', 'Setiap aplikasi punya alamat web sendiri. Bagikan ke keluarga, karyawan, atau anggota.'],
  ['smartphone', 'Satu aplikasi, banyak perangkat', 'Buka dari HP, laptop, atau tablet. Semua orang yang Anda beri akses melihat data yang sama.'],
  ['refresh-cw', 'Pembaruan dari satu tempat', 'Versi baru muncul di Aplikasi saya, lengkap dengan catatannya. Data Anda tetap utuh.'],
  ['wallet', 'Gratis', 'Pemasangannya gratis, dan aplikasinya berjalan di paket gratis Cloudflare.'],
]

/** Links to `/?kategori=...` filter the catalog on the server, so the page needs no script. */
const categoryHref = (category: AppCategory | null) => category ? `/?kategori=${category}#aplikasi` : '/#aplikasi'

export function Landing({ title, apps, category, signedIn, signupOpen }: LandingProps) {
  const start = signedIn ? { href: '/app/pasang', label: 'Pasang aplikasi' } : signupOpen ? { href: '/signup', label: 'Daftar gratis' } : { href: '/login', label: 'Masuk' }
  const used = (Object.keys(APP_CATEGORIES) as AppCategory[]).filter(key => apps.some(app => app.category === key))
  const chosen = category && used.includes(category) ? category : null
  const shown = chosen ? apps.filter(app => app.category === chosen) : apps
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
          <h1>{tight('Aplikasi siap pakai untuk keluarga, usaha, dan komunitas Anda.')}</h1>
          <p class="lede">Dibuka lewat browser di HP atau laptop, tanpa unduh dari Play Store. Pasang dalam beberapa menit, tanpa coding, gratis.</p>
          <div class="actions">
            <a class="button" href="#aplikasi">Lihat aplikasi</a>
            <a class="button button-quiet" href={start.href}>{start.label}</a>
          </div>
          <p class="hero-note"><Glyph name="lock" size={18} /><span>{tight('Data tersimpan di akun Anda, bukan di server kami.')}</span></p>
        </div>
        <Phones />
      </section>

      <section id="aplikasi" class="section" aria-labelledby="aplikasi-judul">
        <div class="section-head">
          <h2 id="aplikasi-judul">Aplikasi yang bisa Anda pasang</h2>
          <p>Setiap aplikasi dipasang terpisah, dengan alamat dan admin sendiri. Pasang sebanyak yang Anda perlukan.</p>
        </div>
        {used.length > 1 && <nav class="chips" aria-label="Kategori aplikasi">
          <a class="chip" href={categoryHref(null)} aria-current={chosen === null ? 'page' : undefined}><Glyph name="app-window" size={17} />Semua</a>
          {used.map(key => <a class="chip" href={categoryHref(key)} aria-current={chosen === key ? 'page' : undefined}><Glyph name={CATEGORY_ICONS[key]} size={17} />{APP_CATEGORIES[key]}</a>)}
        </nav>}
        {shown.length
          ? <ul class="apps">{shown.map(app => <AppCard app={app} signedIn={signedIn} />)}</ul>
          : <p class="empty">Aplikasi pertama sedang disiapkan. Daftar sekarang, dan aplikasinya muncul di sini begitu siap dipasang.</p>}
      </section>

      <section id="cara-kerja" class="section" aria-labelledby="cara-judul">
        <div class="section-head">
          <h2 id="cara-judul">Tidak perlu mengerti teknis</h2>
          <p>{tight('Kalau Anda bisa membuat akun dan menekan tombol, Anda bisa memasang aplikasinya.')}</p>
        </div>
        <ol class="steps">
          <li>
            <h3>Buat akun di sini</h3>
            <p>Cukup nama pengguna dan kata sandi. Akun ini mengingat aplikasi yang sudah Anda pasang.</p>
          </li>
          <li>
            <h3>Hubungkan akun Cloudflare</h3>
            <p>Di sinilah aplikasi Anda berjalan dan datanya disimpan. Daftar gratis cukup dengan email, lalu beri izin memasang aplikasi.</p>
          </li>
          <li>
            <h3>{tight('Pilih aplikasi, lalu pasang')}</h3>
            <p>Beberapa menit kemudian Anda mendapat alamatnya dan menjadi admin pertamanya.</p>
          </li>
        </ol>
        <ul class="gains">
          {GAINS.map(([icon, heading, text]) => <li>
            <h3><Glyph name={icon} size={20} /><span>{heading}</span></h3>
            <p>{text}</p>
          </li>)}
        </ul>
      </section>

      <section class="why" aria-labelledby="why-judul">
        <div class="why-inner">
          <div class="section-head">
            <h2 id="why-judul">Kenapa tidak pakai aplikasi online biasa?</h2>
            <p>{tight('Bisa saja. Bedanya ada di siapa yang memegang data Anda. Untuk catatan kesehatan keluarga, keuangan, atau data pelanggan, itu penting.')}</p>
          </div>
          <div class="compare">
            <div class="compare-col">
              <h3><Glyph name="server" size={22} />Aplikasi online pada umumnya</h3>
              <ul>
                <li>Data Anda tersimpan di server pembuat aplikasinya.</li>
                <li>Pembuatnya bisa membuka data itu, dan aturannya bisa berubah.</li>
                <li>Kalau layanannya berhenti, data Anda ikut terdampak.</li>
              </ul>
            </div>
            <div class="compare-col compare-ours">
              <h3><Glyph name="house" size={22} />{`Aplikasi dari ${title}`}</h3>
              <ul>
                <li>Data Anda tersimpan di akun Cloudflare Anda sendiri.</li>
                <li>Kami tidak bisa membukanya: kami tidak bisa membaca kunci akun Anda.</li>
                <li>Kalau situs ini berhenti, aplikasi Anda tetap berjalan.</li>
              </ul>
            </div>
          </div>
          <div class="ledger">
            <div>
              <h3>Yang kami catat</h3>
              <p>Nama pengguna Anda di sini dan kata sandinya dalam bentuk teracak, serta nama, versi, dan alamat aplikasi yang Anda pasang.</p>
            </div>
            <div>
              <h3>Yang tidak pernah kami simpan</h3>
              <p>Token atau kata sandi akun Cloudflare Anda, rahasia aplikasi, dan isi aplikasi Anda.</p>
            </div>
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
