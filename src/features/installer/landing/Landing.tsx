import { mediaUrl, type Offer, type PublicTag } from '../contract'
import { AppCard, entriesOf, mainTag, pictureOf, type Entry } from './Apps'
import { brief, needsNoCard, type PublicApp } from './apps'
import { appHref, Glyph, Help, Icon, Section, Steps, tight, type Site } from './ui'

// Beranda (`/`): understand it, look at the apps, know the whole effort before making an account
// (docs/installer/website/SPEC.md §3.1). It must read right with no picture, no demo, and no app at all.

const CHOICE = 8
const COLUMNS = 4 // on a laptop

/**
 * A short choice from `entries` (in the catalog's order): featured apps, then one from each pinned tag in turn, the ones
 * without a payment method first. Technical apps only fill what is left. A full choice ends where a row does: a card with
 * a picture takes two places, so the last ones may be left out.
 */
export function choiceOf(entries: Entry[], tags: PublicTag[]): Entry[] {
  const others = entries.filter(({ offer }) => !offer.featured).toSorted((a, b) => Number(needsNoCard(b.offer)) - Number(needsNoCard(a.offer)))
  const byTag = Map.groupBy(others, entry => mainTag(entry, tags))
  const groups = tags.filter(tag => !tag.technical && byTag.has(tag)).map(tag => byTag.get(tag)!)
  const turns = Array.from({ length: Math.max(0, ...groups.map(group => group.length)) }, (_, turn) => groups.flatMap(group => group[turn] ?? [])).flat()
  const choice = [...entries.filter(({ offer }) => offer.featured), ...turns, ...byTag.get(undefined) ?? [], ...others.filter(entry => mainTag(entry, tags)?.technical)].slice(0, CHOICE)
  const places = () => choice.length + choice.filter(({ app }) => pictureOf(app)).length
  if (choice.length === CHOICE) while (places() % COLUMNS && choice.length > COLUMNS) choice.pop()
  return choice
}

/** Real screens of up to two apps, when an admin uploaded any. */
function Phones({ entries }: { entries: Entry[] }) {
  const shown = entries.flatMap(({ offer, app }) => {
    const shot = app.screenshots.find(item => item.kind === 'hp')
    return shot ? [{ offer, shot }] : []
  }).slice(0, 2)
  if (!shown.length) return null
  return <figure class="phones">
    {shown.map(({ offer, shot }, index) => <div class={`phone ${index ? 'phone-back' : 'phone-front'}`}><div class="phone-screen">
      <div class="phone-browser" aria-hidden="true"><p class="phone-address"><Glyph name="lock" size={12} /><span>{offer.usecase}-anda.workers.dev</span></p></div>
      <img src={mediaUrl(shot.key)} alt={`${shot.caption} di aplikasi ${offer.title}`} width="585" height="1170" />
    </div></div>)}
    <figcaption class="phones-caption">Tampilan asli {shown.map(({ offer }) => offer.title).join(' dan ')}, dengan data contoh.</figcaption>
  </figure>
}

function DemoCard({ offer, app }: Entry) {
  return <li>
    {app.screenshot_key && <img src={mediaUrl(app.screenshot_key)} alt={`Tampilan ${offer.title}`} width="1200" height="750" loading="lazy" />}
    <div class="coba-isi">
      <h3><Icon icon={offer.icon} />{offer.title}</h3>
      {needsNoCard(offer) ? <span class="tanda tanda-bebas">Tanpa kartu</span> : <span class="tanda">Perlu metode pembayaran</span>}
      {(app.page.tagline ?? offer.description) && <p>{app.page.tagline ?? brief(offer.description, 160)}</p>}
      <div class="coba-aksi">
        {app.page.demo_url && <a class="button button-small" href={app.page.demo_url} target="_blank" rel="noopener">Coba demo<span class="sr-only"> {offer.title}</span></a>}
        <a class="teks-tautan" href={appHref(offer.usecase)}>Lihat {offer.title}</a>
      </div>
    </div>
  </li>
}

export function Landing({ site, offers, apps, tags }: { site: Site; offers: Offer[]; apps: Map<string, PublicApp>; tags: PublicTag[] }) {
  const entries = entriesOf(offers, apps)
  const featured = entries.filter(({ offer }) => offer.featured).sort((a, b) => Number(needsNoCard(b.offer)) - Number(needsNoCard(a.offer)))
  const demos = featured.filter(({ app }) => app.page.demo_url)
  const choice = choiceOf(entries.filter(entry => !demos.includes(entry)), tags)
  const look = demos.length ? { href: '#demo', label: 'Coba demonya' } : { href: '#aplikasi', label: 'Lihat aplikasinya' }
  const phones = Phones({ entries: featured })
  return <>
    <section class={phones ? 'hero' : 'hero hero-teks'}>
      <div class="hero-text">
        <h1>{tight('Aplikasi milik Anda sendiri, tanpa langganan bulanan.')}</h1>
        <p class="lede">Untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop.</p>
        <div class="actions">
          <a class="button" href={look.href}>{look.label}</a>
          <a class="button button-quiet" href="#cara">Lihat cara memasang</a>
        </div>
        <p class="hero-note"><Glyph name="info" size={18} /><span>Belum kenal Cloudflare? <a href="/kenapa-cloudflare">Baca kenapa kami memakainya</a></span></p>
      </div>
      {phones}
    </section>

    {demos.length > 0 && <Section id="demo" title="Coba dulu, pasang belakangan" lede="Aplikasi ini bisa dibuka tanpa mendaftar. Isinya data contoh, jadi silakan tekan apa saja.">
      <ul class="coba" tabindex={0} aria-label="Aplikasi dengan demo">{demos.map(entry => <DemoCard {...entry} />)}</ul>
    </Section>}

    <Section id="aplikasi" title={demos.length ? 'Aplikasi lainnya' : 'Aplikasi apa yang Anda perlukan?'}
      lede={!entries.length ? 'Belum ada aplikasi yang bisa dipasang saat ini.'
        : 'Label “Tanpa kartu” berarti cukup akun Cloudflare gratis. Untuk yang lain, misalnya yang menyimpan foto atau berkas, Cloudflare meminta metode pembayaran.'}>
      {choice.length > 0 && <ul class="kartu">{choice.map(entry => <AppCard {...entry} />)}</ul>}
      {entries.length > 0 && <p class="actions"><a class="button" href="/aplikasi">Lihat semua aplikasi ({entries.length})</a></p>}
    </Section>

    <section id="privasi" class="why privasi" aria-labelledby="privasi-judul"><div class="why-inner">
      <div class="section-head">
        <h2 id="privasi-judul">Catatan keluarga sebaiknya tidak dititipkan ke orang yang tidak Anda kenal</h2>
        <p>Kebanyakan pembuat aplikasi berniat baik. Tapi kalau servernya bocor, data semua penggunanya bisa ikut terbuka, dan data yang sudah tersebar tidak bisa ditarik kembali.</p>
      </div>
      <ul class="peka">
        <li><Glyph name="heart-pulse" size={24} /><b>Kesehatan</b><span>Penyakit, obat, dan riwayat periksa anak.</span></li>
        <li><Glyph name="wallet" size={24} /><b>Uang</b><span>Penghasilan, utang, dan tabungan.</span></li>
        <li><Glyph name="file-text" size={24} /><b>Dokumen</b><span>KTP, KK, akta, dan ijazah.</span></li>
      </ul>
      <p class="janji">Kami pun belum Anda kenal. Karena itu isi aplikasi Anda tidak dikumpulkan di server kami. Setiap keluarga atau usaha menyimpannya di akun Cloudflare masing-masing.</p>
      <p class="lanjut">Tetap jaga kata sandinya: kata sandi yang lemah atau celah di aplikasi masih bisa membuka data Anda. <a class="teks-tautan" href="/data-anda">Lihat di mana data Anda dan siapa yang bisa melihatnya</a></p>
    </div></section>

    <Section id="kios" title="Punya kios sendiri, bukan menyewa lapak" lede="Aplikasi berjalan di Cloudflare, atas nama Anda. Tidak ada langganan ke WebSIAP, dan kalau WebSIAP tutup, aplikasi Anda tetap berjalan. Gantinya, Anda menyiapkan kiosnya sekali di awal.">
      <p><a class="teks-tautan" href="/kenapa-cloudflare">Kenapa Cloudflare, dan kapan tidak cocok</a></p>
    </Section>

    <Section id="cara" title="Yang perlu Anda lakukan, sekali di awal"
      lede={`Anda perlu ${site.googleOnly ? 'akun Google untuk masuk ke WebSIAP, dan satu akun lagi: Cloudflare' : 'dua akun: WebSIAP dan Cloudflare'}. Ini semua langkahnya.`}>
      <div class="dua">
        <Steps steps={[
          !site.signupOpen ? ['Masuk ke WebSIAP', 'Pendaftaran akun baru sedang ditutup. Yang sudah punya akun tetap bisa masuk.']
            : site.googleOnly ? ['Masuk ke WebSIAP dengan Google', 'Pakai akun Google yang sudah Anda punya. Akun WebSIAP dibuat saat pertama kali masuk, tanpa kata sandi baru.']
              : ['Daftar di WebSIAP', 'Pilih nama pengguna dan kata sandi.'],
          ['Buat akun Cloudflare gratis', 'Pakai email Anda, lalu buka email konfirmasinya. Akun ini tempat aplikasi dan data Anda.'],
          ['Izinkan WebSIAP memasang', 'Cloudflare menampilkan daftar izinnya, Anda yang menyetujui. Kalau Cloudflare memberi kunci untuk disalin, petunjuknya ada di layar.'],
          ['Pilih nama alamat, lalu pasang', 'Misalnya toko-anda. Biarkan halamannya terbuka sampai selesai.'],
          ['Buat admin aplikasi', 'Buka alamatnya, buat akun admin pertama, dan aplikasi siap dipakai. Bagikan alamatnya ke pegawai atau anggota.'],
        ]} />
        <div class="catatan">
          <h3>Untuk aplikasi yang menyimpan foto atau berkas</h3>
          <p>Ada satu langkah tambahan: mengaktifkan penyimpanan berkas di Cloudflare. Cloudflare meminta metode pembayaran untuk itu.</p>
          <p>Ada jatah gratis setiap bulan. Pemakaian di atas jatah itu ditagih Cloudflare ke Anda.</p>
          <p><a class="teks-tautan" href="/biaya">Lihat soal biaya</a></p>
        </div>
      </div>
      <p class="kecil"><a class="teks-tautan" href="/panduan">Baca panduan lengkapnya</a></p>
    </Section>

    <Help site={site} title="Bingung di tengah jalan? Tanya kami." />

    <Section id="tanya-jawab" title="Yang sering ditanyakan">
      <div class="faq">
        {([
          ['Apakah harus bisa komputer?', 'Anda perlu bisa membuat akun dengan email dan mengikuti langkah di layar. Tidak perlu menulis kode atau mengerti server.'],
          ['Apakah ini aplikasi dari Play Store?', 'Bukan. Aplikasinya dibuka lewat browser seperti Chrome atau Safari, dengan alamat sendiri. Jadi bisa dipakai di Android, iPhone, dan laptop.'],
          ['Berapa biayanya?', 'Memasang lewat WebSIAP gratis dan tidak ada langganan. Cloudflare memberi jatah gratis setiap hari. Untuk menyimpan foto dan berkas, Cloudflare meminta metode pembayaran, dan pemakaian di atas jatahnya ditagih ke Anda.'],
          ['Bagaimana kalau WebSIAP tutup?', 'Aplikasi Anda tetap berjalan. Yang berhenti adalah pembaruan dan pemasangan baru dari kami.'],
        ] as const).map(([question, answer]) => <details><summary><span>{tight(question)}</span></summary><p>{answer}</p></details>)}
      </div>
    </Section>

    <section class="closing" aria-labelledby="akhir-judul">
      <h2 id="akhir-judul">{tight('Mulai dari melihat-lihat.')}</h2>
      <p>{demos.length ? 'Coba demonya dulu. Kalau cocok, baru pasang.' : 'Baca dulu apa isinya dan apa yang dibutuhkan. Kalau cocok, baru pasang.'}</p>
      <a class="button button-on-dark" href={demos.length ? '#demo' : '/aplikasi'}>{demos.length ? look.label : 'Lihat semua aplikasi'}</a>
    </section>
  </>
}
