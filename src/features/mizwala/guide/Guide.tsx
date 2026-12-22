import type { Child } from 'hono/jsx'
import { PublicLayout } from '@/public/layout'

// The administrator's guide (/panduan), listed under "Bantuan" in the admin sidebar: setting up the TV and its kiosk
// browser, pairing, the clock, sound, offline use, and what a backup holds. Addresses use the host it is served from.
// Pattern: usecase/qris-bridge's /panduan.

const Section = ({ id, number, title, lead, children }: { id: string; number: number; title: string; lead: string; children: Child }) =>
  <section id={id} class="guide-section">
    <h2><span class="guide-number">{number}</span>{title}</h2>
    <p class="guide-lead">{lead}</p>
    {children}
  </section>

const Steps = ({ items }: { items: [string, Child][] }) =>
  <ol class="guide-steps">{items.map(([title, body]) => <li><strong>{title}</strong><span>{body}</span></li>)}</ol>

const SECTIONS = [['perangkat', 'Perangkat'], ['kiosk', 'Aplikasi kiosk'], ['pasang', 'Memasangkan layar'], ['jam', 'Jam TV'], ['suara', 'Suara'], ['offline', 'Tanpa internet'], ['backup', 'Backup']] as const

export function Guide({ origin }: { origin: string }) {
  const tv = `${origin}/tv`
  return <PublicLayout>
    <main class="guide">
      <header class="guide-hero">
        <p class="eyebrow">Panduan pengurus</p>
        <h1>Menyiapkan layar masjid</h1>
        <p>Dari TV baru sampai jadwal sholat tampil, tetap jalan saat internet putus, dan adzan berbunyi sendiri. Isi layar (slide, audio, info masjid) diatur dari halaman admin; panduan ini membahas TV-nya.</p>
      </header>
      <nav class="guide-toc" aria-label="Isi panduan">{SECTIONS.map(([id, label]) => <a href={`#${id}`}>{label}</a>)}</nav>

      <Section id="perangkat" number={1} title="Perangkat" lead="TV Android, Android TV box (STB), atau tablet. Layar membuka satu alamat web dan menyimpan isinya.">
        <ul class="guide-list">
          <li>Alamat layar: <code>{tv}</code>. Harus <b>https</b>: tanpa itu TV tidak bisa menyimpan isi untuk dipakai tanpa internet.</li>
          <li>Ruang kosong: semua gambar, video, dan audio diunduh ke tiap TV. Lihat ruang kosong tiap TV di menu <b>Layar</b>, lalu sesuaikan <b>Batas ruang media</b> di Pengaturan umum → Media dengan TV yang paling kecil.</li>
          <li>Video: MP4 (H.264). Ukuran yang lebih kecil lebih cepat sampai ke semua TV.</li>
          <li>Layar boleh dipasang tegak: susunannya mengikuti posisi TV. Template dan warna dipilih di <b>Tampilan layar</b>, dan bisa dibedakan per TV di <b>Layar</b>.</li>
        </ul>
      </Section>

      <Section id="kiosk" number={2} title="Aplikasi kiosk" lead="Browser biasa bisa dipakai untuk mencoba. Untuk sehari-hari pakai browser kiosk yang menyala sendiri saat TV hidup, misalnya Fully Kiosk Browser.">
        <Steps items={[
          ['Pasang aplikasinya', 'Dari Play Store di TV atau STB.'],
          ['Alamat awal', <>Isi alamat awal (Start URL) dengan <code>{tv}</code>.</>],
          ['Menyala sendiri', 'Aktifkan pilihan untuk membuka aplikasi saat perangkat menyala (start on boot), supaya setelah listrik padam layar kembali sendiri.'],
          ['Suara otomatis', 'Izinkan audio dan video diputar otomatis (autoplay). Tanpa ini adzan tidak berbunyi sampai ada yang menekan tombol remote.'],
          ['Layar tetap menyala', 'Aktifkan pilihan agar layar tidak mati sendiri (keep screen on). Untuk mengistirahatkan panel, pakai Jadwal tidur layar di menu Tampilan layar: layar menjadi gelap tanpa mematikan TV.'],
        ]} />
        <p class="guide-note">Nama menu berbeda-beda antar aplikasi dan versi. Yang penting: alamat awal, menyala sendiri, suara otomatis, dan layar tetap menyala.</p>
      </Section>

      <Section id="pasang" number={3} title="Memasangkan layar" lead="Sekali saja per TV. Setelah itu TV mengambil isi terbaru sendiri.">
        <Steps items={[
          ['Buka alamat layar di TV', <>TV menampilkan kode 6 angka dan kode QR.</>],
          ['Setujui dari HP pengurus', <>Pindai kode QR (langsung membuka menu <b>Layar</b> dengan kode terisi), atau buka menu <b>Layar</b> dan ketik kodenya. Beri nama, misalnya "Ruang utama".</>],
          ['Selesai', 'Dalam beberapa detik TV menampilkan jadwal sholat dan isinya. Kode berlaku 10 menit dan diganti otomatis.'],
        ]} />
        <p>Menu <b>Layar</b> menunjukkan tiap TV online atau tidak, kontennya terbaru atau belum, dan ruang kosongnya. TV yang dicabut tetap menampilkan isi terakhir (tidak pernah gelap saat sholat) dan menampilkan kode baru di pojok sampai dipasangkan lagi.</p>
      </Section>

      <Section id="jam" number={4} title="Jam TV" lead="Waktu sholat dihitung di TV dari jam TV. Jam yang salah berarti adzan yang salah.">
        <ul class="guide-list">
          <li>Saat online, layar mencocokkan jamnya dengan server sendiri; jam TV yang sedikit melenceng tidak masalah.</li>
          <li>Banyak STB tidak punya baterai jam: setelah listrik padam tanpa internet, jamnya kembali ke tanggal lama. Layar mengenalinya dan menampilkan <b>"Jam perangkat belum benar"</b> alih-alih jadwal yang salah.</li>
          <li>Bila pesan itu muncul: sambungkan internet sebentar (cukup sekali), atau atur jam di pengaturan TV.</li>
          <li>Di pengaturan TV, aktifkan tanggal dan waktu otomatis dari jaringan, dan zona waktu yang benar (WIB, WITA, atau WIT).</li>
        </ul>
      </Section>

      <Section id="suara" number={5} title="Suara" lead="Adzan dan murottal diatur di menu Audio, dan diputar oleh TV sendiri pada waktunya.">
        <ul class="guide-list">
          <li>Bila browser menolak memutar suara sendiri, TV menampilkan tulisan merah <b>"Suara diblokir"</b>. Tekan satu tombol remote atau sentuh layar sekali, lalu izinkan suara otomatis di aplikasi kiosk supaya tidak terulang.</li>
          <li>Coba dari menu <b>Fase ibadah → Uji di TV → Adzan</b>: semua TV yang online memutar adzan sebagai uji (paling lama 30 detik).</li>
          <li><b>Hentikan audio di TV</b> (menu Audio) menghentikan yang sedang diputar di TV yang online.</li>
        </ul>
      </Section>

      <Section id="offline" number={6} title="Tanpa internet" lead="Internet hanya dibutuhkan untuk memasangkan layar dan menerima isi baru.">
        <ul class="guide-list">
          <li>Jam, jadwal sholat, kalender Hijriah, fase ibadah, slide, video, dan audio tetap jalan. Pojok layar menulis <b>"Offline · konten tersimpan"</b>.</li>
          <li>Slide YouTube dan halaman web dilewati selama offline. "Uji di TV" dan "Hentikan audio" hanya sampai ke TV yang online.</li>
          <li>Perubahan dari admin sampai ke TV dalam beberapa detik saat online, atau saat internet kembali. Versi aplikasi baru juga dipasang TV sendiri.</li>
        </ul>
      </Section>

      <Section id="backup" number={7} title="Backup" lead="Menu Backup mengunduh seluruh database sebagai satu file .sql.">
        <ul class="guide-list">
          <li>File itu berisi pengaturan, jadwal, petugas, kas, slide, daftar media, dan akun.</li>
          <li><b>File gambar, video, dan audio tidak ikut</b>: tersimpan terpisah di penyimpanan media (R2). Simpan file aslinya di komputer atau drive pengurus supaya bisa diunggah lagi bila perlu.</li>
          <li>Simpan file backup di tempat aman: berisi hash kata sandi semua akun.</li>
        </ul>
      </Section>
    </main>
  </PublicLayout>
}
