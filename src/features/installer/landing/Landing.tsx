import { mediaUrl, type Offer, type PublicTag } from '../contract'
import { appHref, Glyph, Help, Icon, Section, Steps, tight, type Site } from './ui'
import { brief, needsNoCard, type PublicApp } from './apps'

// Beranda (`/`): understand it, look at the apps, know the whole effort before making an account
// (docs/installer/website/SPEC.md §3.1). It must read right with no picture, no demo, and no app at all.

type Entry = { offer: Offer; app: PublicApp }

export const CardBadge = ({ offer }: { offer: Offer }) => needsNoCard(offer) ? <span class="tanda tanda-bebas">Tanpa kartu</span> : null

function Row({ offer, app }: Entry) {
  const text = app.page.summary ?? brief(offer.description, 80)
  return <li class={needsNoCard(offer) ? undefined : 'berkas'}><a href={appHref(offer.usecase)}><b>{offer.title}</b><CardBadge offer={offer} />{text && <span>{text}</span>}</a></li>
}

/** The apps by their first pinned tag, in the tags' order; technical tags together, and the rest in one last group. */
function groupsOf(entries: Entry[], tags: PublicTag[]) {
  const pinned = tags.filter(tag => tag.pinned)
  const tagOf = ({ offer }: Entry) => offer.tags.map(slug => pinned.find(tag => tag.slug === slug)).find(tag => tag !== undefined)
  const ordered = entries.toSorted((a, b) => Number(needsNoCard(b.offer)) - Number(needsNoCard(a.offer)))
  const byTag = Map.groupBy(ordered, tagOf)
  const groups = pinned.filter(tag => !tag.technical && byTag.has(tag)).map(tag => ({ name: tag.name, icon: tag.icon as string, entries: byTag.get(tag)! }))
  const rest = byTag.get(undefined)
  if (rest) groups.push({ name: groups.length ? 'Lainnya' : 'Semua aplikasi', icon: 'app-window', entries: rest })
  return { groups, technical: ordered.filter(entry => tagOf(entry)?.technical) }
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

function FeaturedCard({ offer, app }: Entry) {
  return <li>
    {app.screenshot_key && <img src={mediaUrl(app.screenshot_key)} alt={`Tampilan ${offer.title}`} width="1200" height="750" loading="lazy" />}
    <div class="coba-isi">
      <h3><Icon icon={offer.icon} />{offer.title}</h3>
      {needsNoCard(offer) ? <CardBadge offer={offer} /> : <span class="tanda">Perlu metode pembayaran</span>}
      {(app.page.tagline ?? offer.description) && <p>{app.page.tagline ?? brief(offer.description, 160)}</p>}
      <div class="coba-aksi">
        {app.page.demo_url && <a class="button button-small" href={app.page.demo_url} target="_blank" rel="noopener">Coba demo<span class="sr-only"> {offer.title}</span></a>}
        <a class="teks-tautan" href={appHref(offer.usecase)}>Lihat {offer.title}</a>
      </div>
    </div>
  </li>
}

export function Landing({ site, offers, apps, tags }: { site: Site; offers: Offer[]; apps: Map<string, PublicApp>; tags: PublicTag[] }) {
  const entries = offers.map(offer => ({ offer, app: apps.get(offer.usecase)! }))
  const { groups, technical } = groupsOf(entries, tags)
  const featured = entries.filter(({ offer }) => offer.featured).sort((a, b) => Number(needsNoCard(b.offer)) - Number(needsNoCard(a.offer)))
  const demos = featured.filter(({ app }) => app.page.demo_url)
  const cards = demos.length ? demos : featured
  const withFiles = entries.some(({ offer }) => !needsNoCard(offer))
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

    {cards.length > 0 && <Section id="demo" title={demos.length ? 'Coba dulu, pasang belakangan' : 'Beberapa untuk dilihat dulu'}
      lede={demos.length ? 'Aplikasi ini bisa dibuka tanpa mendaftar. Isinya data contoh, jadi silakan tekan apa saja.' : 'Buka halamannya untuk melihat apa isinya, apa yang dibutuhkan, dan berapa biayanya.'}>
      <ul class="coba" tabindex={0} aria-label={demos.length ? 'Aplikasi dengan demo' : 'Aplikasi pilihan'}>{cards.map(entry => <FeaturedCard {...entry} />)}</ul>
    </Section>}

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

    <Section id="aplikasi" className="section katalog" title="Semua aplikasi, menurut kebutuhan"
      lede={!entries.length ? 'Belum ada aplikasi yang bisa dipasang saat ini.'
        : withFiles ? 'Label “Tanpa kartu” berarti cukup akun Cloudflare gratis. Untuk aplikasi lain, misalnya yang menyimpan foto atau berkas, Cloudflare meminta metode pembayaran.'
          : 'Semua aplikasi ini cukup memakai akun Cloudflare gratis, tanpa kartu.'}>
      {withFiles && entries.some(({ offer }) => needsNoCard(offer)) && <label class="saring"><input type="checkbox" />Tampilkan yang tanpa kartu saja</label>}
      <div class="kelompok-semua">
        {groups.map(group => <section class="kelompok"><h3><Icon icon={group.icon} size={22} />{group.name}</h3><ul class="baris">{group.entries.map(entry => <Row {...entry} />)}</ul></section>)}
      </div>
      {technical.length > 0 && <details class="teknis" id="teknis">
        <summary><Glyph name="code" /><span>Untuk yang paham teknis</span></summary>
        <div><p>Alat untuk pengembang dan pengelola server.</p><ul class="baris">{technical.map(entry => <Row {...entry} />)}</ul></div>
      </details>}
    </Section>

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
      <a class="button button-on-dark" href={look.href}>{look.label}</a>
    </section>
  </>
}
