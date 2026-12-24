import type { Child } from 'hono/jsx'
import { CLOUDFLARE_GRANTS, CLOUDFLARE_SIGNUP, CLOUDFLARE_TOKENS, R2_DASHBOARD, WORKERS_DASHBOARD } from '../contract'
import { Facts, Glyph, Help, Out, Points, Section, Steps, tight, type Site } from './ui'

// The pages that explain (docs/installer/website/SPEC.md §3.3, §3.4, §3.6). Every sentence about what WebSIAP stores or
// does has its source in the table of §3.6: change both together. Facts about Cloudflare were read on 2026-12-24.

const PRICES = 'https://developers.cloudflare.com/workers/platform/pricing/'
const FILE_PRICES = 'https://developers.cloudflare.com/r2/pricing/'

const Head = ({ title, children }: { title: string; children: Child }) => <header class="judul"><h1>{tight(title)}</h1><p class="lede">{children}</p></header>

export function WhyCloudflare({ site, demos }: { site: Site; demos: boolean }) {
  return <>
    <Head title="Kenapa harus membuat akun Cloudflare?">Supaya aplikasi dan datanya milik Anda. Ibarat berdagang, Anda punya kios sendiri, bukan menyewa lapak.</Head>

    <section class="section" aria-labelledby="apa-judul"><div class="section-head">
      <h2 id="apa-judul">Apa itu Cloudflare?</h2>
      <p>Perusahaan internet yang menyediakan tempat untuk menjalankan situs dan aplikasi. Siapa pun bisa membuat akun gratis dengan email.</p>
      <p>WebSIAP menyediakan aplikasinya dan memasangkannya ke akun Anda. Setelah itu, aplikasi berjalan di sana, bukan di tempat kami.</p>
    </div></section>

    <section class="why" aria-labelledby="kios-judul"><div class="why-inner">
      <div class="section-head"><h2 id="kios-judul">Kios sendiri atau lapak sewaan?</h2></div>
      <div class="compare">
        <div class="compare-col"><h3><Glyph name="server" size={22} />Menyewa lapak</h3><ul>
          <li>Aplikasi dan data ada di tempat pembuatnya.</li>
          <li>Biasanya bayar terus selama dipakai.</li>
          <li>Kalau pembuatnya tutup, Anda ikut pindah.</li>
        </ul></div>
        <div class="compare-col compare-ours"><h3><Glyph name="store" size={22} />Punya kios sendiri</h3><ul>
          <li>Aplikasi dan data ada di akun Cloudflare Anda.</li>
          <li>Tidak ada langganan ke WebSIAP.</li>
          <li>Anda sendiri yang memegang kuncinya.</li>
        </ul></div>
      </div>
    </div></section>

    <Section id="untung" title="Apa untungnya bagi Anda">
      <Facts rows={[
        ['Data di akun Anda', <>Isi aplikasi tidak dikumpulkan di server kami. <a href="/data-anda">Lihat di mana data Anda</a></>],
        ['Tanpa langganan ke WebSIAP', 'Aplikasi yang sudah terpasang tidak menagih bulanan.'],
        ['Tidak bergantung pada kami', 'Kalau WebSIAP berhenti, aplikasi tetap berjalan. Yang hilang adalah pembaruan dari kami.'],
        ['Repotnya di awal', 'Akun Cloudflare cukup dibuat sekali. Aplikasi kedua bisa memakai akun yang sama.'],
        ['Alamat sendiri', 'Aplikasi mendapat alamat gratis dari Cloudflare. Kalau Anda punya domain, domain itu bisa dipasang nanti.'],
      ]} />
    </Section>

    <Section id="tanggung" title="Yang menjadi tanggung jawab Anda" lede="Punya kios sendiri berarti memegang kuncinya sendiri.">
      <Points icon="key" className="dua-kolom" items={[
        'Simpan email dan kata sandi Cloudflare. Kami tidak bisa memulihkannya.',
        'Buat cadangan data secara berkala dari halaman admin aplikasi.',
        'Tekan tombol Perbarui saat ada versi baru.',
        'Perhatikan jatah pemakaian Cloudflare, terutama kalau memakai penyimpanan berkas.',
      ]} />
    </Section>

    <Section id="biaya" title="Kapan Cloudflare meminta uang?">
      <Facts rows={[
        ['Paket gratis', 'Tidak perlu kartu. Kalau jatah harian habis, aplikasi bisa berhenti sampai pukul 07.00 WIB, saat jatahnya dihitung ulang.'],
        ['Foto dan berkas', 'Cloudflare meminta metode pembayaran untuk mengaktifkannya. Ada jatah gratis setiap bulan; di atas itu Anda ditagih.'],
        ['Paket berbayar', <>Pilihan Anda sendiri, kalau pemakaian sudah melewati jatah gratis. Cloudflare bisa mengubah harga dan jatahnya. <a href="/biaya">Lihat soal biaya</a></>],
      ]} />
    </Section>

    <Section id="tidak" title="Kapan WebSIAP tidak cocok" lede="Lebih baik tahu sekarang daripada setelah memasang.">
      <Points icon="x" className="tidak" items={[
        'Anda ingin langsung memakai tanpa membuat akun lain. Aplikasi berlangganan biasa lebih praktis.',
        'Tidak ada orang yang bisa memegang akun dan membuat cadangan.',
        'Anda butuh jaminan layanan tertulis atau petugas yang siaga 24 jam.',
        'Aplikasinya harus menyimpan banyak foto, tetapi Anda tidak ingin mendaftarkan metode pembayaran.',
        'Aturan lembaga Anda mewajibkan data disimpan di Indonesia. Lokasi penyimpanannya ditentukan Cloudflare.',
      ]} />
      <div class="actions"><a class="button" href={demos ? '/#demo' : '/#aplikasi'}>{demos ? 'Masih cocok? Coba demonya' : 'Masih cocok? Lihat aplikasinya'}</a></div>
    </Section>

    <Help site={site} title="Belum yakin? Tanyakan dulu." />
  </>
}

/** `shop`: the title of the app that reads region data from our own service, while it is in the catalog. */
export function YourData({ site, shop }: { site: Site; shop: string | null }) {
  const { googleOnly, info } = site
  return <>
    <Head title="Di mana data Anda, dan siapa yang bisa melihatnya">Isi aplikasi ada di akun Cloudflare Anda. WebSIAP hanya mencatat yang diperlukan untuk memasang dan memperbarui.</Head>

    <Section id="simpan" title="Apa disimpan di mana">
      <Facts rows={[
        ['Di akun Cloudflare Anda', 'Semua isi aplikasi: catatan, foto, dan akun orang yang memakainya. Juga kit pemulihan, yaitu kunci untuk memasang ulang aplikasi.'],
        ['Di WebSIAP', `${googleOnly ? 'Dari akun Google Anda: nama, email, alamat foto profil, dan nomor pengenal.'
          : 'Nama pengguna dan kata sandi Anda dalam bentuk teracak. Kalau masuk dengan Google: nama, email, alamat foto profil, dan nomor pengenal akun Google.'} Dari pemasangan: nama dan nomor akun Cloudflare, aplikasi yang dipasang, versinya, dan alamatnya.`],
        ['Di WebSIAP, kalau Anda menyalakannya', 'Izin Cloudflare untuk dipakai di perangkat lain. Izin itu dikunci di browser Anda dengan sandi yang tidak kami terima.'],
        ['Hanya lewat di WebSIAP', 'Izin Cloudflare Anda, kunci aplikasi saat memasang, dan kode sekali pakai saat mencadangkan. Kami meneruskannya tanpa menyimpannya. File cadangannya diunduh langsung dari aplikasi Anda.'],
        info.help && ['Di WhatsApp', 'Obrolan Anda dengan kami saat meminta bantuan. Jangan kirim kata sandi atau foto dokumen.'],
      ]} />
    </Section>

    <Section id="lihat" title="Siapa yang bisa melihat isinya">
      <Facts rows={[
        ['Anda dan orang yang Anda beri akun', 'Sesuai peran yang Anda atur di aplikasi.'],
        ['Pemegang akun Cloudflare Anda', 'Siapa pun yang bisa masuk ke akun itu bisa mengambil isi aplikasinya. Pakai kata sandi yang kuat dan nyalakan verifikasi dua langkah.'],
        ['Cloudflare', 'Datanya ada di komputer mereka, seperti layanan hosting lain. Aturannya mengikuti kebijakan privasi Cloudflare.'],
        ['WebSIAP', 'Kami tidak punya akun di aplikasi Anda dan tidak menyimpan isinya. Tapi izin yang Anda berikan bisa mengubah program aplikasi, dan program bisa membaca isinya. Karena itu, cabut izinnya kalau sudah selesai.'],
        ['Layanan lain', 'Sebagian aplikasi mengirim data ke layanan seperti WhatsApp, pembayaran, atau AI. Lihat bagian “Dikirim ke mana” di halaman tiap aplikasi. Kalau belum kami periksa, halamannya mengatakan begitu.'],
      ]} />
    </Section>

    <Section id="bocor" title="Kalau WebSIAP bocor" lede="Tidak ada situs yang kebal. Ini akibatnya kalau catatan di server kami dicuri.">
      <div class="dua sama">
        <div class="catatan"><h3>Bisa terbuka</h3><Points icon="x" className="tidak" items={[
          ...googleOnly ? ['Nama, email, dan alamat foto profil Google Anda'] : ['Nama pengguna Anda, dan nama serta email Google kalau Anda masuk dengannya', 'Kata sandi WebSIAP dalam bentuk teracak. Yang lemah bisa ditebak.'],
          'Aplikasi apa yang Anda pasang, dan alamatnya',
          'Izin Cloudflare yang Anda simpan, dalam keadaan terkunci. Sandi yang lemah bisa ditebak.',
        ]} /></div>
        <div class="catatan"><h3>Tidak ada di catatan kami</h3><Points items={['Isi aplikasi Anda', 'Kata sandi Google dan Cloudflare Anda', 'File cadangan dan kit pemulihan']} /></div>
      </div>
      <p class="tegas">Kalau situs kami sampai dikuasai orang lain, izin Cloudflare yang masih aktif bisa disalahgunakan, termasuk untuk membuka isi aplikasi. Karena itu, <a href="#cabut">cabut izinnya</a> setelah selesai memasang atau memperbarui.</p>
    </Section>

    <Section id="percaya" title="Kenapa saya harus percaya WebSIAP?" lede="Pertanyaan yang wajar, karena Anda belum mengenal kami. Kami berusaha agar sesedikit mungkin yang perlu Anda percayai.">
      <Facts rows={[
        ['Yang tidak perlu Anda percayakan', 'Penyimpanan. Isi aplikasi semua pengguna tidak terkumpul di satu tempat milik kami.'],
        ['Yang tetap perlu Anda percayai', 'Program aplikasinya. Kami yang membuatnya dan memperbaruinya, jadi program itu bisa saja punya celah.'],
        info.sourceUrl !== null && ['Yang bisa diperiksa', <><Out href={info.sourceUrl}>Kode programnya bisa dilihat siapa saja</Out>. Kalau Anda punya kenalan yang paham, minta ia memeriksanya.</>],
        info.license !== null && ['Lisensi', info.license.url ? <Out href={info.license.url}>{info.license.name}</Out> : info.license.name],
        ['Hubungan setelah terpasang', `Aplikasi tidak melaporkan isi atau pemakaiannya kepada kami. Saat Anda membuka Aplikasi saya, WebSIAP menanyakan versi aplikasi dan apakah adminnya sudah dibuat.${shop ? ` ${shop} mengambil daftar wilayah dari layanan kami.` : ''}`],
        info.about !== null && ['Siapa kami', <a href="/tentang">Tentang &amp; Kontak</a>],
      ]} />
    </Section>

    <Section id="cabut" title="Mencabut izin WebSIAP" lede="Aplikasi yang sudah terpasang tetap berjalan. Anda hanya perlu memberi izin lagi saat memperbarui.">
      <Steps steps={[
        ['Lupakan izinnya di WebSIAP', 'Buka Akun Cloudflare, lalu tekan Putuskan koneksi. Ini menghapusnya dari WebSIAP, belum dari Cloudflare.'],
        ['Kalau Anda menyetujui izinnya di halaman Cloudflare', <>Izinnya berakhir sendiri setelah sekitar satu jam. Untuk mencabutnya sekarang, buka <Out href={CLOUDFLARE_GRANTS}>daftar aplikasi yang Anda izinkan di Cloudflare</Out>, lalu tekan Revoke di baris WebSIAP.</>],
        ['Kalau Anda membuat kunci di Cloudflare', <>Buka <Out href={CLOUDFLARE_TOKENS}>API Tokens di Cloudflare</Out>, lalu hapus yang bernama Websiap.</>],
      ]} />
    </Section>

    <Section id="hapus" title="Menghapus semuanya" lede="Unduh cadangan dulu kalau isinya masih diperlukan. Yang sudah dihapus tidak bisa kami kembalikan.">
      <Steps steps={[
        ['Hapus aplikasinya', 'Di Aplikasi saya, tekan Kelola, lalu buka Penghapusan aplikasi. Catatan di dalam aplikasi ikut terhapus. Pilih juga untuk menghapus kit pemulihannya.'],
        ['Hapus foto dan berkas', 'Penyimpanan berkas dan indeks pencarian tidak ikut terhapus. WebSIAP menyebutkan namanya, lalu Anda menghapusnya di Cloudflare.'],
        ['Hapus akun WebSIAP', <>Buka <a href="/app/hapus-akun">Hapus akun saya</a>, yang juga ada di halaman Profil. Halamannya menyebutkan apa yang dihapus dan apa yang tetap ada, lalu meminta konfirmasi.</>],
        ['Tutup akun Cloudflare, kalau tidak dipakai lagi', 'Lakukan di pengaturan profil Cloudflare Anda.'],
      ]} />
    </Section>

    <Help site={site} title="Ada yang masih mengganjal?">Tanyakan sebelum memasang. Tidak perlu menyebut isi data Anda.</Help>
  </>
}

export function Guide({ site }: { site: Site }) {
  return <>
    <Head title="Panduan memasang dan merawat aplikasi">Urut dari awal. Anda tidak perlu menulis kode; cukup membuat akun, menekan tombol, dan membaca yang tertulis di layar.</Head>

    <Section id="akun" title="Masuk ke WebSIAP">
      <Steps steps={[
        !site.signupOpen ? ['Masuk ke WebSIAP', 'Pendaftaran akun baru sedang ditutup. Yang sudah punya akun tetap bisa masuk.']
          : site.googleOnly ? ['Masuk ke WebSIAP', <>Buka <a href="/login">halaman masuk</a> dan pakai akun Google Anda. Akun WebSIAP dibuat saat pertama kali masuk.</>]
            : ['Daftar di WebSIAP', <>Buka <a href="/signup">halaman daftar</a>, lalu pilih nama pengguna dan kata sandi.</>],
      ]} />
    </Section>

    <Section id="akun-cloudflare" title="Daftar akun Cloudflare" lede="Gratis dan tidak perlu kartu. Halamannya berbahasa Inggris, jadi tulisan tombolnya kami sebutkan. Kalau sudah punya akun, lewati bagian ini.">
      <Steps steps={[
        ['Buka halaman daftar', <>Buka <Out href={CLOUDFLARE_SIGNUP}>halaman daftar Cloudflare</Out>.</>],
        ['Isi email dan kata sandi', 'Isi Email dengan alamat yang masih Anda pakai, dan Password dengan kata sandi baru. Lalu tekan Create Account.'],
        ['Buka email konfirmasinya', 'Cari email dari Cloudflare, lalu tekan link di dalamnya. Kalau tidak ada, periksa folder Spam.'],
        ['Email belum datang? Kirim ulang', 'Di Cloudflare, buka My Profile. Di bagian Email Address, tekan Send verification email. Kalau tombol itu tidak ada, email Anda sudah terkonfirmasi.'],
        ['Simpan kata sandinya', 'Akun Cloudflare memegang semua aplikasi Anda. Kami tidak bisa memulihkannya kalau kata sandinya hilang.'],
      ]} />
    </Section>

    <Section id="alamat" title="Aktifkan alamat workers.dev" lede="Ini alamat gratis dari Cloudflare untuk aplikasi Anda, misalnya toko-anda.nama-akun.workers.dev. WebSIAP mengaktifkannya saat memasang, jadi bagian ini hanya perlu kalau pemasangan bilang akun Anda belum punya alamat, atau kalau Anda ingin memilih nama akunnya.">
      <Steps steps={[
        ['Buka Workers & Pages', <>Masuk ke Cloudflare, lalu buka <Out href={WORKERS_DASHBOARD}>halaman Workers &amp; Pages</Out>. Alamat akun dibuat otomatis saat halaman ini pertama kali dibuka.</>],
        ['Periksa alamatnya', 'Cari tulisan Your subdomain. Di situ tertulis nama-akun.workers.dev milik Anda.'],
        ['Ganti namanya kalau mau', 'Tekan Change di sebelahnya. Lakukan sebelum memasang aplikasi pertama, karena nama ini ikut dalam alamat semua aplikasi di akun itu.'],
        ['Kembali ke WebSIAP', 'Lanjutkan pemasangan. Kalau tadi gagal, tekan Coba lagi.'],
      ]} />
    </Section>

    <Section id="berkas" title="Kalau aplikasinya menyimpan foto atau berkas" lede="Lewati bagian ini kalau aplikasinya berlabel “Tanpa kartu”.">
      <Steps steps={[
        ['Buka penyimpanan berkas di Cloudflare', <>Namanya R2. Buka <Out href={R2_DASHBOARD}>halaman R2 di Cloudflare</Out>.</>],
        ['Aktifkan', <>Cloudflare meminta metode pembayaran. Ada jatah gratis setiap bulan; pemakaian di atasnya ditagih ke Anda. <a href="/biaya">Lihat soal biaya</a></>],
      ]} />
    </Section>

    <Section id="memasang" title="Pasang aplikasinya">
      <Steps steps={[
        ['Pilih aplikasi', <>Buka halaman <a href="/#aplikasi">aplikasinya</a>, lalu tekan Pasang.</>],
        ['Hubungkan akun Cloudflare', 'Ikuti tombolnya ke Cloudflare, pilih akun Anda, lalu setujui izinnya. Kalau tombol itu tidak ada atau gagal, pakai cara API token: halaman Cloudflare terbuka dengan izin yang sudah diisi, Anda membuat tokennya, lalu menempelkannya di WebSIAP.'],
        ['Isi nama alamat', 'Huruf kecil, angka, dan tanda hubung, misalnya toko-anda. Nama ini tidak bisa diganti setelah dipasang.'],
        ['Tekan Pasang dan tunggu', 'Jangan tutup halamannya sampai selesai. Kalau ada langkah yang gagal, tekan Coba lagi.'],
        ['Buat admin aplikasi', 'Tekan Buka aplikasi dan buat admin. Akun admin ini terpisah dari akun WebSIAP dan Cloudflare, jadi catat kata sandinya.'],
      ]} />
    </Section>

    <Section id="cadangan" title="Buat cadangan" lede="Lakukan secara berkala, dan selalu sebelum memperbarui. Simpan filenya di tempat aman: isinya semua catatan aplikasi.">
      <Steps steps={[
        ['Buka Aplikasi saya', 'Tekan Kelola pada aplikasinya, lalu Cadangan data.'],
        ['Unduh', 'Tekan Buat cadangan sekarang, lalu Unduh cadangan. Kalau versinya belum mendukung, WebSIAP mengarahkan Anda ke menu Backup di aplikasi.'],
        ['Simpan foto dan berkas sendiri', 'File cadangan berisi catatan, bukan foto dan berkas yang diunggah.'],
      ]} />
    </Section>

    <Section id="memperbarui" title="Perbarui aplikasi" lede="Tidak ada pembaruan yang berjalan sendiri. Anda yang menekan tombolnya.">
      <Steps steps={[
        ['Lihat tandanya', 'Di Aplikasi saya muncul tulisan Pembaruan tersedia kalau ada versi baru.'],
        ['Baca, cadangkan, perbarui', 'Tekan tulisan itu, baca perubahannya, buat cadangan, lalu tekan Perbarui. Akun dan data Anda tetap.'],
      ]} />
    </Section>

    <Section id="domain" title="Pakai alamat domain sendiri" lede="Boleh dilewati. Alamat gratis dari Cloudflare tetap bisa dipakai.">
      <Steps steps={[
        ['Siapkan domainnya di Cloudflare', 'Domain dibeli terpisah, lalu diarahkan ke akun Cloudflare yang sama. Kalau belum pernah, minta bantuan orang yang paham.'],
        ['Pasang di WebSIAP', 'Di Aplikasi saya, tekan Kelola, lalu Alamat & domain. Langkah ini perlu API token, karena izin biasa tidak mencakup domain.'],
      ]} />
    </Section>

    <Section id="macet" title="Kalau macet">
      <Facts rows={[
        ['Koneksi Cloudflare berakhir', 'Izinnya memang singkat. Hubungkan lagi, lalu lanjutkan.'],
        ['Pemasangan berhenti di tengah', 'Tekan Coba lagi. Halamannya melanjutkan pemasangan yang sama.'],
        ['Akun belum punya alamat workers.dev', <>Buka Workers &amp; Pages di Cloudflare sekali, lalu tekan Coba lagi. <a href="#alamat">Lihat langkahnya</a></>],
        ['Alamat workers.dev satu aplikasi mati', <>Di <Out href={WORKERS_DASHBOARD}>Workers &amp; Pages</Out>, pilih aplikasinya, buka Settings, lalu Domains &amp; Routes. Di baris workers.dev, tekan Enable.</>],
        ['Lupa kata sandi admin aplikasi', 'Di Aplikasi saya, tekan Kelola, lalu Akses admin. Kalau versi aplikasinya mendukung, Anda bisa membuat link pemulihan.'],
        ['Aplikasi berhenti pada hari yang ramai', 'Jatah harian Cloudflare mungkin habis. Jatahnya dihitung ulang pukul 07.00 WIB.'],
      ]} />
    </Section>

    <Help site={site} title="Masih bingung? Tanya kami." />
  </>
}

export function Costs({ site }: { site: Site }) {
  return <>
    <Head title="Berapa biayanya, dan kapan bisa ditagih">WebSIAP tidak menagih langganan. Aplikasi berjalan di akun Cloudflare Anda, jadi kalau ada tagihan, datangnya dari Cloudflare.</Head>

    <Section id="siapa" title="Siapa menagih apa">
      <Facts rows={[
        ['WebSIAP', 'Tidak ada biaya memasang, memperbarui, atau berlangganan.'],
        ['Cloudflare, paket gratis', 'Rp0 dan tidak perlu kartu. Kalau jatahnya habis, aplikasi bisa berhenti, bukan ditagih.'],
        ['Cloudflare, penyimpanan berkas', 'Perlu metode pembayaran. Ada jatah gratis setiap bulan; pemakaian di atasnya ditagih.'],
        ['Cloudflare, paket berbayar', 'Hanya kalau Anda memilihnya sendiri.'],
        ['Domain sendiri', 'Tidak wajib. Kalau ingin, domain dibeli dan diperpanjang di penjual domain.'],
      ]} />
    </Section>

    <Section id="jatah" title="Jatah gratis Cloudflare" lede="Dipakai bersama oleh semua aplikasi di satu akun. Angka ini kami baca pada 24 Desember 2026, dan Cloudflare bisa mengubahnya.">
      <Facts rows={[
        ['Permintaan', '100.000 setiap hari. Membuka satu halaman bisa memakai beberapa permintaan.'],
        ['Catatan yang dibaca', '5 juta baris setiap hari.'],
        ['Catatan yang disimpan atau diubah', '100.000 baris setiap hari.'],
        ['Foto dan berkas', '10 GB setiap bulan, dengan 1 juta kali menyimpan dan 10 juta kali membuka.'],
        ['Kapan dihitung ulang', 'Jatah harian setiap pukul 07.00 WIB.'],
      ]} />
      <p class="kecil">Harga resmi, dalam bahasa Inggris: <Out href={PRICES}>paket Cloudflare</Out> dan <Out href={FILE_PRICES}>penyimpanan berkas</Out>.</p>
    </Section>

    <Section id="hemat" title="Supaya tidak kaget">
      <Points items={[
        'Pilih aplikasi berlabel “Tanpa kartu” kalau tidak ingin mendaftarkan metode pembayaran.',
        'Di WebSIAP, buka Akun Cloudflare untuk melihat pemakaian akun Anda.',
        'Hapus foto dan berkas yang tidak diperlukan lagi.',
        'Kalau aplikasi sudah dihapus, hapus juga penyimpanan berkasnya di Cloudflare. WebSIAP tidak menghapusnya.',
      ]} />
    </Section>

    <Help site={site} title="Ragu soal biaya? Tanyakan dulu." />
  </>
}
