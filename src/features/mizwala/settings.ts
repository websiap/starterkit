// Mizwala's settings (docs/mizwala/SPEC.md). All public: the TV page reads them embedded in the page, and a mosque's
// location and prayer settings are no secret. Pure: no React, Hono, database, or astronomy imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { DEFAULT_PALETTE, DEFAULT_TEMPLATE, PALETTES, TEMPLATES } from './lib/look'
import { METHODS } from './lib/methods'

const correction = (name: string) => ({
  section: 'sholat', type: 'number', label: `Koreksi ${name} (menit)`, default: 0, min: -30, max: 30, integer: true, public: true,
}) as const

const count = (section: string, label: string, fallback: number, min: number, max: number, description?: string) => ({
  section, type: 'number', label, description, default: fallback, min, max, integer: true, public: true,
}) as const

const declaration = defineSettings({
  sections: [
    { id: 'sholat', title: 'Waktu sholat', description: 'Lokasi masjid dan cara menghitung jadwal. Dihitung di TV, jadi tetap jalan tanpa internet.', order: 20 },
    { id: 'tampilan', title: 'Tampilan TV', description: 'Template, warna, dan ukuran huruf layar TV. Berlaku untuk semua TV; tampilan satu TV bisa dibedakan di halaman Layar.', order: 21 },
    { id: 'media', title: 'Media', description: 'Gambar, video, dan audio untuk slide.', order: 23 },
    { id: 'fase', title: 'Fase ibadah', description: 'Layar berganti sendiri menjelang adzan, saat adzan, menjelang iqomah, dan saat sholat.', order: 22, toggle: 'mizwala.phasesOn' },
    { id: 'tidur', title: 'Jadwal tidur layar', description: 'Pada jam tertentu layar menjadi gelap dengan jam kecil, supaya panel TV awet. Layar bangun sendiri menjelang tiap waktu sholat. TV tidak dimatikan.', order: 24, toggle: 'mizwala.sleepOn' },
    { id: 'musiman', title: 'Ramadhan dan qurban', description: 'Layar tarawih dan kontak panitia qurban.', order: 25 },
  ],
  settings: {
    'mizwala.address': {
      section: 'site', type: 'text', label: 'Alamat masjid', description: 'Tampil di bawah nama masjid pada layar TV.', default: '', maxLength: 120, public: true,
    },
    'mizwala.shortName': {
      section: 'site', type: 'text', label: 'Nama singkat untuk TV', description: 'Boleh kosong. Kalau diisi, layar TV memakai nama ini. Nama yang panjang bergeser perlahan di TV.', default: '', maxLength: 40, public: true,
    },
    'mizwala.latitude': {
      section: 'sholat', type: 'number', label: 'Lintang (latitude)', description: 'Contoh Jakarta: -6.1754. Isi lewat halaman Waktu sholat (tombol GPS).', default: -6.1754, min: -90, max: 90, public: true,
    },
    'mizwala.longitude': {
      section: 'sholat', type: 'number', label: 'Bujur (longitude)', description: 'Contoh Jakarta: 106.8272.', default: 106.8272, min: -180, max: 180, public: true,
    },
    'mizwala.utcOffset': {
      section: 'sholat', type: 'select', label: 'Zona waktu', default: '420', public: true,
      options: [{ value: '420', label: 'WIB (UTC+7)' }, { value: '480', label: 'WITA (UTC+8)' }, { value: '540', label: 'WIT (UTC+9)' }],
    },
    'mizwala.method': {
      section: 'sholat', type: 'select', label: 'Metode hisab', default: 'kemenag', public: true, options: METHODS.map(({ value, label }) => ({ value, label })),
    },
    'mizwala.highland': {
      section: 'sholat', type: 'boolean', label: 'Dataran tinggi', description: 'Hanya untuk metode KEMENAG. Di kecamatan yang dihitung Kemenag sebagai dataran tinggi, Maghrib sekitar 4 menit lebih lambat dan Terbit lebih awal. Cocokkan di halaman Waktu sholat.', default: false, public: true,
    },
    'mizwala.ihtiyat': {
      section: 'sholat', type: 'number', label: 'Ihtiyat (menit)', description: 'Menit pengaman: ditambahkan ke tiap waktu sholat, dikurangkan dari Terbit. Pada metode KEMENAG, Dzuhur mendapat 1 menit lagi seperti tabel resminya.', default: 2, min: 0, max: 10, integer: true, public: true,
    },
    'mizwala.correctSubuh': correction('Subuh'),
    'mizwala.correctDzuhur': correction('Dzuhur'),
    'mizwala.correctAshar': correction('Ashar'),
    'mizwala.correctMaghrib': correction('Maghrib'),
    'mizwala.correctIsya': correction('Isya'),
    'mizwala.showImsak': { section: 'sholat', type: 'boolean', label: 'Tampilkan Imsak', default: true, public: true },
    'mizwala.showTerbit': { section: 'sholat', type: 'boolean', label: 'Tampilkan Terbit', default: true, public: true },
    'mizwala.hijriCorrection': {
      section: 'sholat', type: 'number', label: 'Koreksi tanggal Hijriah (hari)', description: 'Geser semua tanggal Hijriah. Awal bulan hasil sidang isbat diatur di halaman Waktu sholat.', default: 0, min: -2, max: 2, integer: true, public: true,
    },
    'mizwala.template': {
      section: 'tampilan', type: 'select', label: 'Template', description: 'Bentuk mendatar atau tegak mengikuti posisi TV.', default: DEFAULT_TEMPLATE, public: true,
      options: TEMPLATES.map(({ value, label }) => ({ value, label })),
    },
    'mizwala.palette': {
      section: 'tampilan', type: 'select', label: 'Warna', default: DEFAULT_PALETTE, public: true,
      options: PALETTES.map(({ value, label }) => ({ value, label })),
    },
    'mizwala.textScale': count('tampilan', 'Ukuran huruf slide dan teks berjalan (%)', 100, 80, 140, 'Jam, hitung mundur, dan jadwal sholat sudah memenuhi layar, jadi tidak ikut berubah.'),
    'mizwala.showLogo': { section: 'tampilan', type: 'boolean', label: 'Tampilkan logo', description: 'Logo diunggah di halaman Logo & aplikasi.', default: true, public: true },
    'mizwala.showIqomah': { section: 'tampilan', type: 'boolean', label: 'Tampilkan jam iqomah', description: 'Di jadwal, bersama tiap waktu sholat. Hitung mundur iqomah tidak ikut berubah; lamanya diatur di Fase ibadah.', default: true, public: true },
    'mizwala.fridaySlide': { section: 'tampilan', type: 'boolean', label: 'Slide petugas Jumat otomatis', description: 'Dari Maghrib hari Kamis sampai Dzuhur hari Jumat, bila petugas Jumat sudah diisi.', default: true, public: true },
    'mizwala.tickerSpeed': {
      section: 'tampilan', type: 'select', label: 'Kecepatan teks berjalan', default: 'normal', public: true,
      options: [{ value: 'slow', label: 'Lambat' }, { value: 'normal', label: 'Sedang' }, { value: 'fast', label: 'Cepat' }],
    },
    'mizwala.mediaBudgetMb': {
      section: 'media', type: 'number', label: 'Batas ruang media (MB)', description: 'Semua media diunduh ke tiap TV. Sesuaikan dengan ruang kosong TV yang paling kecil (lihat menu Layar).', default: 2000, min: 100, max: 20000, integer: true,
    },
    'mizwala.phasesOn': { section: 'fase', type: 'boolean', label: 'Aktifkan fase ibadah', default: true, public: true },
    'mizwala.beforeAdzanMin': count('fase', 'Menjelang adzan (menit)', 5, 0, 30, '0 = tanpa hitung mundur adzan.'),
    'mizwala.adzanMin': count('fase', 'Lama adzan (menit)', 4, 1, 15, 'Bila file adzan dipasang di menu Audio, lama adzan mengikuti panjang file.'),
    'mizwala.iqomahSubuh': count('fase', 'Jeda iqomah Subuh (menit)', 10, 0, 30, '0 = langsung sholat.'),
    'mizwala.iqomahDzuhur': count('fase', 'Jeda iqomah Dzuhur (menit)', 8, 0, 30),
    'mizwala.iqomahAshar': count('fase', 'Jeda iqomah Ashar (menit)', 8, 0, 30),
    'mizwala.iqomahMaghrib': count('fase', 'Jeda iqomah Maghrib (menit)', 5, 0, 30),
    'mizwala.iqomahIsya': count('fase', 'Jeda iqomah Isya (menit)', 8, 0, 30),
    'mizwala.sholatMin': count('fase', 'Lama sholat (menit)', 10, 1, 30),
    'mizwala.khutbahMin': count('fase', 'Lama khutbah Jumat (menit)', 30, 10, 60, 'Hari Jumat, setelah adzan Dzuhur: layar khutbah, lalu sholat.'),
    'mizwala.syuruqMin': count('fase', 'Pemberitahuan syuruq (menit)', 15, 0, 30, 'Setelah matahari terbit: waktu dilarang sholat. 0 = tidak ditampilkan.'),
    'mizwala.sholatScreen': {
      section: 'fase', type: 'select', label: 'Layar saat sholat', default: 'clock', public: true,
      options: [{ value: 'clock', label: 'Gelap dengan jam kecil' }, { value: 'black', label: 'Gelap total' }, { value: 'calm', label: 'Tenang, dengan nama sholat' }],
    },
    'mizwala.iqomahMessage': {
      section: 'fase', type: 'text', label: 'Pesan menjelang iqomah', default: 'Luruskan dan rapatkan shaf', maxLength: 80, public: true,
    },
    'mizwala.sleepOn': { section: 'tidur', type: 'boolean', label: 'Aktifkan jadwal tidur', default: false, public: true },
    'mizwala.sleepFrom': { section: 'tidur', type: 'time', label: 'Tidur mulai', default: '22:00', public: true },
    'mizwala.sleepUntil': { section: 'tidur', type: 'time', label: 'Tidur sampai', description: 'Boleh melewati tengah malam (22:00 sampai 03:00).', default: '03:00', public: true },
    'mizwala.sleepWakeMin': count('tidur', 'Bangun sebelum waktu sholat (menit)', 20, 5, 120, 'Layar tetap menyala sampai fase ibadah selesai, paling sedikit 30 menit setelah waktu sholat.'),
    'mizwala.tarawihMin': count('musiman', 'Layar gelap saat tarawih (menit)', 60, 0, 180, 'Malam bulan Ramadhan, setelah sholat Isya. 0 = tidak ada.'),
    'mizwala.qurbanContact': {
      section: 'musiman', type: 'text', label: 'Kontak panitia qurban', description: 'Tampil di slide qurban bila masih ada slot tersedia. Contoh: Pak Budi 0812-3456-7890.', default: '', maxLength: 80, public: true,
    },
    'mizwala.beep': { section: 'fase', type: 'boolean', label: 'Bunyi beep', description: 'Saat hitung mundur adzan mulai dan saat iqomah. Aktifkan juga izin suara otomatis di aplikasi kiosk TV.', default: false, public: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
