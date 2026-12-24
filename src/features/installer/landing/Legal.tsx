import { CLOUDFLARE_GRANTS, CLOUDFLARE_TOKENS } from '../contract'
import type { SiteInfo } from '../site'
import { Facts, Help, Out, Points, Section, Steps, tight, type Site } from './ui'

// The pages only the owner can publish (docs/installer/website/SPEC.md §4.5): each exists while its settings are filled
// in, and says nothing the owner did not enter or the code does not do.

type Owner = NonNullable<SiteInfo['owner']>
const Email = ({ owner }: { owner: Owner }) => <a href={`mailto:${owner.email}`}>{owner.email}</a>

export function About({ site, owner, story }: { site: Site; owner: Owner; story: string }) {
  const { help } = site.info
  return <>
    <header class="judul"><h1>Tentang &amp; Kontak</h1></header>
    <section class="section cerita" aria-label="Cerita">{story.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => <p>{part}</p>)}</section>
    <Section id="kontak" title="Menghubungi kami">
      <Facts rows={[
        ['Penanggung jawab', owner.name],
        owner.city !== null && ['Kota', owner.city],
        ['Email', <Email owner={owner} />],
        help?.hours != null && ['Jam membalas WhatsApp', help.hours],
        ['Hubungan dengan Cloudflare', 'Tidak ada. WebSIAP bukan bagian dari Cloudflare dan tidak mewakilinya.'],
      ]} />
    </Section>
    <Help site={site} title="Lebih suka lewat WhatsApp?" />
  </>
}

export function Privacy({ site, owner, privacy }: { site: Site; owner: Owner; privacy: NonNullable<SiteInfo['privacy']> }) {
  return <>
    <header class="judul"><h1>Privasi</h1><p class="lede">Data pribadi yang disimpan WebSIAP, untuk apa, berapa lama, dan cara menghapusnya. Penjelasan sehari-harinya ada di <a href="/data-anda">Data Anda</a>.</p></header>

    <Section id="siapa" title="Penanggung jawab" lede={<>{owner.name}{owner.city && `, ${owner.city}`}. Pertanyaan dan permintaan soal data pribadi: <Email owner={owner} />.</>} />

    <Section id="simpan" title="Yang kami simpan">
      <Facts rows={[
        // Accounts made in the other login mode keep their data, so both kinds are always named.
        ['Akun, dari Google', 'Kalau Anda masuk dengan Google: nomor pengenal akun Google, alamat email, nama, dan alamat foto profil. Nama pengguna dibuat dari alamat email.'],
        ['Akun, dengan kata sandi', `Nama pengguna dan kata sandi dalam bentuk teracak.${site.googleOnly ? ' Ini hanya untuk admin WebSIAP dan akun lama; anggota masuk dengan Google.' : ''}`],
        ['Pemasangan', 'Nama dan nomor akun Cloudflare, aplikasi yang dipasang, versinya, nama alamatnya, dan domainnya. Admin WebSIAP bisa melihat daftar ini.'],
        ['Izin Cloudflare', 'Hanya kalau Anda menyalakan sinkronisasi. Izinnya dikunci di browser Anda dengan sandi yang tidak kami terima.'],
        ['Tanda masuk', 'Satu cookie agar Anda tetap masuk, paling lama 7 hari, dan cookie sementara saat masuk dengan Google.'],
        ['Alamat internet (IP)', 'Dicatat sementara untuk membatasi percobaan masuk yang berulang.'],
      ]} />
    </Section>

    <Section id="lewat" title="Yang lewat tetapi tidak disimpan" lede="Izin Cloudflare Anda, kunci aplikasi saat memasang, dan jawaban Cloudflare. Kami meneruskannya untuk mengerjakan yang Anda minta. Isi aplikasi Anda tidak dikirim ke WebSIAP." />

    <Section id="pihak" title="Pihak lain yang mengolahnya">
      <Facts rows={[
        ['Cloudflare', 'WebSIAP sendiri berjalan di Cloudflare, jadi data di atas ada di server mereka.'],
        ['Google', 'Mengetahui bahwa Anda masuk ke WebSIAP, kalau Anda memakai akun Google.'],
        ['WhatsApp', <>Menyampaikan obrolan kalau Anda meminta bantuan lewat WhatsApp.{privacy.chatDays !== null && ` Kami menghapus obrolan bantuan setelah ${privacy.chatDays} hari.`}</>],
      ]} />
    </Section>

    <Section id="lama" title="Berapa lama dan cara menghapus">
      <Facts rows={[
        ['Selama akun ada', 'Data akun dan daftar pemasangan disimpan sampai akunnya dihapus.'],
        ['Menghapus akun', <>Buka <a href="/app/hapus-akun">Hapus akun saya</a> setelah masuk, atau kirim permintaan ke <Email owner={owner} />. Akun, daftar pemasangan, dan izin yang disinkronkan ikut terhapus.</>],
        ['Cadangan kami', `Data yang sudah dihapus masih ada di riwayat database kami di Cloudflare selama 30 hari, dan di cadangan yang kami unduh paling lama ${privacy.backupDays} hari.`],
        ['Aplikasi Anda', <>Tidak ikut terhapus, karena ada di akun Cloudflare Anda. <a href="/data-anda#hapus">Lihat cara menghapus semuanya</a></>],
      ]} />
    </Section>

    <Section id="risiko" title="Kalau situs kami dikuasai orang lain" lede="Orang itu bisa menyalahgunakan izin Cloudflare yang masih aktif, atau menawarkan pembaruan palsu. Pembaruan hanya terpasang kalau Anda sendiri yang memulainya. Cabut izin yang tidak dipakai lagi.">
      <p><a class="teks-tautan" href="/data-anda#cabut">Lihat cara mencabut izin</a></p>
    </Section>
  </>
}

export function Terms({ site, owner }: { site: Site; owner: Owner }) {
  const { license, help } = site.info
  return <>
    <header class="judul"><h1>Ketentuan</h1><p class="lede">{tight('Siapa bertanggung jawab atas apa saat Anda memakai WebSIAP.')}</p></header>
    <Section id="kami" title="Yang kami lakukan">
      <Points items={['Menyediakan aplikasi dan memasangnya ke akun Cloudflare Anda saat Anda memintanya.', 'Menyediakan pembaruan. Anda yang memutuskan kapan memasangnya.']} />
    </Section>
    <Section id="anda" title="Yang menjadi tanggung jawab Anda">
      <Points items={['Akun Cloudflare Anda, kata sandinya, dan tagihannya.', 'Isi aplikasi, orang yang Anda beri akses, dan aturan yang berlaku untuk data mereka.', 'Membuat dan menyimpan cadangan.']} />
    </Section>
    <Section id="batas" title="Batasnya">
      <Facts rows={[
        ['Tanpa jaminan selalu aktif', 'WebSIAP, Cloudflare, dan aplikasinya bisa terganggu. Kami tidak menjanjikan waktu aktif atau waktu perbaikan tertentu.'],
        help && ['Bantuan pemasangan', 'Bantuan lewat WhatsApp sementara ini gratis dan bisa berhenti. Kami menemani, dan Anda yang menekan tombolnya.'],
        license && ['Lisensi aplikasi', license.url ? <Out href={license.url}>{license.name}</Out> : license.name],
        ['Cloudflare', 'Pemakaian Cloudflare mengikuti ketentuan Cloudflare sendiri.'],
        ['Perubahan', 'Ketentuan ini bisa berubah. Yang berlaku adalah yang ada di halaman ini.'],
        ['Pertanyaan', <>{owner.name}, <Email owner={owner} /></>],
      ]} />
    </Section>
  </>
}

/** After "Hapus akun saya". `withdrawn` (DeletedAccount) only picks one of these sentences. */
export function Deleted({ withdrawn }: { withdrawn?: string }) {
  const grants = <Out href={CLOUDFLARE_GRANTS}>daftar aplikasi yang Anda izinkan di Cloudflare</Out>
  return <>
    <header class="judul"><h1>Akun WebSIAP Anda sudah dihapus</h1><p class="lede">Daftar pemasangan dan izin yang Anda simpan ikut terhapus. Aplikasi Anda tetap berjalan di akun Cloudflare Anda.</p></header>
    <Section id="sisa" title="Yang masih bisa Anda lakukan sendiri">
      <Steps steps={[
        withdrawn === 'done' ? ['Izin dari halaman Cloudflare', <>Cloudflare sudah menerima permintaan kami untuk mencabut izin di tab tadi. Untuk memastikan, lihat {grants}.</>]
          : [withdrawn === 'failed' ? 'Izin dari halaman Cloudflare belum tercabut' : 'Periksa izin di Cloudflare', <>{withdrawn === 'failed' && 'Cloudflare tidak menerima permintaan kami. '}Izinnya berakhir sendiri setelah sekitar satu jam. Untuk mencabutnya sekarang, buka {grants}, lalu tekan Revoke di baris WebSIAP.</>],
        ['Hapus API token, kalau pernah membuatnya', <>Buka <Out href={CLOUDFLARE_TOKENS}>API Tokens di Cloudflare</Out>, lalu hapus yang bernama Websiap.</>],
        ['Putuskan sambungan di Google, kalau masuk dengan Google', <>Buka <Out href="https://myaccount.google.com/connections">sambungan akun Google Anda</Out>, pilih WebSIAP, lalu hapus sambungannya.</>],
        ['Aplikasinya tidak dipakai lagi?', 'Hapus dari halaman Workers di Cloudflare. Penyimpanan berkasnya dihapus terpisah.'],
      ]} />
      <div class="actions"><a class="button" href="/">Ke halaman depan</a></div>
    </Section>
  </>
}

/** An unknown or hidden app, and a page whose settings are still empty. The same answer for all. */
export const Missing = () => <section class="judul">
  <h1>Halaman tidak ditemukan</h1>
  <p class="lede">Alamatnya mungkin salah, atau halamannya sudah tidak ada.</p>
  <div class="actions"><a class="button" href="/">Ke halaman depan</a><a class="button button-quiet" href="/#aplikasi">Lihat semua aplikasi</a></div>
</section>
