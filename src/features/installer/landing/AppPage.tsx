import { mediaUrl, SENT_WHEN, type AppPage as PageData, type Offer } from '../contract'
import { needsNoCard, type PublicApp } from './apps'
import { Facts, Glyph, Help, installHref, Points, Section, type Site } from './ui'

// `/aplikasi/<usecase>`: one app, before installing (docs/installer/website/SPEC.md §3.2). A part nobody filled in is
// left out, except where the app's data goes: silence there could be read as "nowhere".

function SentTo({ page: { data_sent: rows, data_sent_version: checked }, offered }: { page: PageData; offered: string }) {
  return <>
    {rows.length > 0 && <ul class="kirim">{rows.map(row => <li><b>{row.service}</b><span>{row.what}</span><small>{SENT_WHEN[row.when]}</small></li>)}</ul>}
    <p>{!checked ? rows.length ? 'Daftar ini belum selesai kami periksa.' : 'Belum kami periksa. Jangan anggap tidak ada data yang dikirim.'
      : `${rows.length ? '' : 'Kami tidak menemukan pengiriman ke layanan lain. '}Diperiksa pada versi ${checked}.${checked === offered ? '' : ` Versi yang dipasang sekarang ${offered}, jadi daftarnya bisa berubah.`}`}</p>
  </>
}

export function AppPage({ site, offer, app: { page, screenshots } }: { site: Site; offer: Offer; app: PublicApp }) {
  const { title } = offer
  const files = offer.r2Buckets.length > 0
  const free = needsNoCard(offer)
  const closed = !site.signedIn && !site.signupOpen
  const lede = page.tagline ?? offer.description
  const install = <a class={page.demo_url ? 'button button-quiet' : 'button'} href={installHref(offer.usecase, site.signedIn)}>Pasang {title}</a>
  const intro = <div>
    <h1>{title}</h1>
    {lede && <p class="lede">{lede}</p>}
    <div class="tanda-semua">
      {free ? <span class="tanda tanda-bebas">Tanpa kartu</span> : <span class="tanda">Perlu metode pembayaran</span>}
      <span class="tanda">Versi {offer.version}</span>
    </div>
    <div class="actions">
      {page.demo_url && <a class="button" href={page.demo_url} target="_blank" rel="noopener">Coba demo</a>}
      {install}
    </div>
    {page.demo_url && <p class="kecil">Demo berisi data contoh dan tidak perlu mendaftar.</p>}
    {closed && <p class="kecil">Pendaftaran akun baru sedang ditutup. Yang sudah punya akun tetap bisa memasang.</p>}
  </div>
  return <>
    <nav class="jejak" aria-label="Lokasi halaman"><a href="/#aplikasi">Aplikasi</a> / {title}</nav>
    <section class="section app-atas">
      {page.audience.length > 0
        ? <div class="dua">{intro}<div class="catatan"><h2>Untuk siapa</h2><Points items={page.audience} /></div></div>
        : intro}
    </section>

    {screenshots.length > 0 && <Section id="layar" title="Tampilannya" lede={`Gambar asli, dengan data contoh.${screenshots.length > 1 ? ' Geser untuk melihat yang lain.' : ''}`}>
      <ul class="layar" tabindex={0} aria-label={`Tangkapan layar ${title}`}>
        {screenshots.map((shot, index) => <li class={shot.kind === 'laptop' ? 'lebar' : undefined}>
          <img src={mediaUrl(shot.key)} alt={shot.caption} {...(shot.kind === 'laptop' ? { width: 1200, height: 750 } : { width: 585, height: 1170 })} loading={index ? 'lazy' : undefined} />
          <p aria-hidden="true">{shot.caption}</p>
        </li>)}
      </ul>
    </Section>}

    {page.features.length > 0 && <Section id="fitur" title="Yang bisa dilakukan"><Points className="dua-kolom" items={page.features} /></Section>}

    <Section id="perlu" title="Yang dibutuhkan dan biayanya">
      <Facts rows={[
        site.googleOnly
          ? ['Akun Google', 'Untuk masuk ke WebSIAP, tempat Anda memasang dan memperbarui. Akun WebSIAP gratis.']
          : ['Akun WebSIAP', 'Gratis. Tempat Anda memasang dan memperbarui aplikasi.'],
        ['Akun Cloudflare', free ? `Gratis, tanpa kartu. ${title} tidak memakai penyimpanan berkas yang meminta metode pembayaran.`
          : files ? `Akunnya gratis, tetapi ${title} menyimpan foto atau berkas. Untuk mengaktifkan penyimpanannya, Cloudflare meminta metode pembayaran.`
            : `Akunnya gratis, tetapi ukuran ${title} melebihi batas paket gratis Cloudflare, jadi perlu paket berbayarnya.`],
        ['Perangkat', 'HP atau laptop dengan browser dan internet.'],
        ['Biaya ke WebSIAP', 'Tidak ada biaya pasang dan tidak ada langganan.'],
        ['Biaya ke Cloudflare', <>
          {offer.worker.freePlan
            ? 'Rp0 selama pemakaiannya di bawah jatah gratis. Jatah harian dipakai bersama oleh semua aplikasi di akun Anda. Kalau habis, aplikasi bisa berhenti sampai pukul 07.00 WIB.'
            : 'Mengikuti harga paket berbayar Cloudflare.'}
          {files && ' Penyimpanan berkas punya jatah gratis setiap bulan; pemakaian di atasnya ditagih ke Anda.'} <a href="/biaya">Lihat soal biaya</a>
        </>],
      ]} />
    </Section>

    <Section id="data" title={`Data Anda di ${title}`}>
      <div class="kotak-data">
        <div>
          <h3><Glyph name="lock" />Data disimpan di mana</h3>
          <p>Di akun Cloudflare Anda, di database milik aplikasi ini.{files ? ' Foto dan berkas ada di penyimpanan berkas akun yang sama.' : ` ${title} tidak memakai penyimpanan berkas.`}{!!offer.vectorize?.length && ' Indeks pencariannya juga ada di akun itu.'}</p>
        </div>
        <div><h3><Glyph name="send" />Dikirim ke mana</h3><SentTo page={page} offered={offer.version} /></div>
      </div>
      <p class="kecil"><a href="/data-anda">Lihat siapa saja yang bisa melihat data Anda</a></p>
    </Section>

    <Section id="pasang" title={`Pasang ${title}`} lede={closed ? 'Pendaftaran akun baru sedang ditutup. Kalau sudah punya akun WebSIAP, Anda bisa masuk dan memasangnya.'
      : `${site.signedIn ? 'Anda akan diminta' : 'Anda akan diminta masuk ke WebSIAP,'} menghubungkan akun Cloudflare, lalu memilih nama alamat.`}>
      <div class="actions">
        <a class="button" href={installHref(offer.usecase, site.signedIn)}>Pasang {title}</a>
        <a class="button button-quiet" href="/#cara">Lihat semua langkah</a>
      </div>
    </Section>

    <Help site={site} app={title} title={`Ragu ${title} cocok atau tidak?`} />
  </>
}
