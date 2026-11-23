import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'donations-contact', title: 'Kontak CS', description: 'Nomor WhatsApp yang dihubungi donatur dari halaman kampanye dan invoice.', order: 200 },
    { id: 'donations-campaign-pages', title: 'Halaman kampanye', description: 'Tampilan bawaan halaman kampanye. Setiap kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.', order: 210 },
    { id: 'donations-brand', title: 'Identitas & tampilan', description: 'Warna aksen dan tanda “didukung oleh” pada halaman publik. Nama situs diatur di bagian Situs.', order: 205 },
    { id: 'donations-region', title: 'Wilayah, zona waktu & mata uang', description: 'Zona waktu untuk tanggal dan jam yang ditampilkan, serta mata uang bawaan kampanye baru. Mengganti mata uang tidak pernah mengubah nilai donasi lama.', order: 206 },
    { id: 'donations-security', title: 'Keamanan & anti-spam', description: 'Batas kiriman per hari dan verifikasi Turnstile yang diperiksa di server.', order: 218 },
    { id: 'donations-receipts', title: 'Kuitansi', description: 'Tampilan kuitansi publik di /kuitansi/<nomor invoice> yang dibuka lewat kode QR dan bisa dicetak atau diunduh dari browser.', order: 220 },
  ],
  settings: {
    'donations.csWhatsapp': {
      section: 'donations-contact', type: 'text', label: 'Nomor WhatsApp CS', default: '', maxLength: 24, public: true,
      description: 'Tampil sebagai tombol WhatsApp di halaman publik dan sebagai kontak bantuan di invoice. Format bebas, misalnya 0812-3456-7890. Kosongkan untuk menyembunyikan tombolnya.',
    },
    'donations.whatsappButtonText': {
      section: 'donations-contact', type: 'text', label: 'Teks tombol WhatsApp', default: 'Butuh bantuan?', maxLength: 60, public: true,
      description: 'Kalimat kecil di samping tombol WhatsApp. Kosongkan bila tidak perlu.',
    },
    'donations.campaignMenuType': {
      section: 'donations-campaign-pages', type: 'select', label: 'Susunan bagian halaman', default: 'tab', public: true,
      options: [{ value: 'tab', label: 'Tab' }, { value: 'list', label: 'Bersusun' }],
      description: 'Tab menampilkan bagian halaman kampanye sebagai tab; Bersusun menampilkannya berurutan ke bawah. Kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.',
    },
    'donations.campaignReadmore': {
      section: 'donations-campaign-pages', type: 'boolean', label: 'Potong cerita panjang', default: true, public: true,
      description: 'Tampilkan tombol “Baca selengkapnya” pada cerita yang panjang di halaman kampanye. Kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.',
    },
    'donations.themeColor': {
      section: 'donations-brand', type: 'text', label: 'Warna aksen', default: '#296c4e', public: true, maxLength: 7,
      // The four names are the values of the old closed list, still valid so a saved choice keeps its colour.
      validate: v => /^(#[0-9a-fA-F]{6}|green|blue|teal|amber)?$/.test(v) ? null : 'Tulis kode warna hex 6 digit, misalnya #296c4e.',
      description: 'Warna tombol dan sorotan di halaman publik, dalam kode hex seperti #296c4e. Contoh: #296c4e hijau, #2563a8 biru, ' +
        '#0f766e teal, #a16207 kuning tua. Warna terang tetap aman: teks tombol otomatis menjadi gelap agar terbaca.',
    },
    'donations.poweredBy': {
      section: 'donations-brand', type: 'boolean', label: 'Tampilkan “Didukung oleh”', default: true, public: true,
      description: 'Baris kecil di footer halaman publik. Isinya nama situs, bukan tautan ke pihak lain.',
    },
    'donations.timezone': {
      section: 'donations-region', type: 'select', label: 'Zona waktu', default: 'Asia/Jakarta', public: true,
      options: [{ value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' }, { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' }, { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' }, { value: 'Asia/Kuala_Lumpur', label: 'Malaysia (Asia/Kuala_Lumpur)' }],
      description: 'Dipakai untuk tanggal dan jam yang ditampilkan. Waktu di database selalu UTC, jadi mengganti zona tidak menggeser data lama.',
    },
    'donations.defaultCurrency': {
      section: 'donations-region', type: 'select', label: 'Mata uang bawaan', default: 'IDR', public: true,
      options: [{ value: 'IDR', label: 'Rupiah (IDR)' }, { value: 'MYR', label: 'Ringgit (MYR)' }],
      description: 'Dipakai kampanye baru dan kalkulator zakat. Kampanye yang sudah ada tetap memakai mata uangnya sendiri; tidak ada nilai lama yang diganti label.',
    },
    'donations.spamEnabled': {
      section: 'donations-security', type: 'boolean', label: 'Batasi kiriman', default: false, public: true,
      description: 'Batasi jumlah donasi dari satu jaringan atau satu nomor per hari. Mati secara bawaan: nyalakan setelah melihat pola kiriman yang nyata.',
    },
    'donations.spamPerIp': {
      section: 'donations-security', type: 'number', label: 'Maksimal per IP per hari', default: 5, min: 1, max: 100, integer: true, public: true,
      description: 'Donasi dari satu alamat IP dalam 24 jam terakhir. Kantor atau warnet yang ramai bisa menaikkannya.',
    },
    'donations.spamPerNumber': {
      section: 'donations-security', type: 'number', label: 'Maksimal per nomor per hari', default: 3, min: 1, max: 100, integer: true, public: true,
      description: 'Donasi dari satu nomor WhatsApp dalam 24 jam terakhir.',
    },
    'donations.turnstileSiteKey': {
      section: 'donations-security', type: 'text', label: 'Turnstile site key', default: '', maxLength: 64, public: true,
      description: 'Site key dari Cloudflare Turnstile. Kosongkan untuk mematikan verifikasi. Kunci uji Cloudflare juga bisa dipakai: 1x00000000000000000000AA selalu lolos.',
    },
    'donations.turnstileSecret': {
      section: 'donations-security', type: 'text', label: 'Turnstile secret key', default: '', maxLength: 96,
      description: 'Secret key yang diperiksa di server. Hanya disimpan di server. Kunci uji 1x…AA selalu lolos, 2x…AA selalu ditolak.',
    },
    'donations.receiptTitle': {
      section: 'donations-receipts', type: 'text', label: 'Judul kuitansi', default: 'Kuitansi donasi', maxLength: 60, public: true,
      description: 'Tercetak di atas kuitansi, di bawah nama organisasi.',
    },
    'donations.receiptOrg': {
      section: 'donations-receipts', type: 'text', label: 'Nama organisasi', default: '', maxLength: 80, public: true,
      description: 'Nama yang tercetak paling atas. Kosongkan untuk memakai nama situs.',
    },
    'donations.receiptAddress': {
      section: 'donations-receipts', type: 'textarea', label: 'Alamat & kontak', default: '', maxLength: 300, public: true,
      description: 'Satu atau dua baris di bawah nama organisasi. Kosongkan bila tidak perlu.',
    },
    'donations.receiptNote': {
      section: 'donations-receipts', type: 'textarea', label: 'Catatan penutup', default: 'Terima kasih atas donasi Anda. Semoga menjadi kebaikan yang berlanjut.', maxLength: 300, public: true,
      description: 'Kalimat penutup di bagian bawah kuitansi.',
    },
    'donations.receiptShowQr': {
      section: 'donations-receipts', type: 'boolean', label: 'Tampilkan kode QR', default: true, public: true,
      description: 'Kode QR membuka halaman pernyataan publik kuitansi ini. Matikan bila kuitansi akan dibagikan sebagai gambar.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
