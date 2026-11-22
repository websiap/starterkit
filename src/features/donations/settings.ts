import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { CTA_MODES, PROOF_POSITIONS, PROOF_STYLES } from './contract'

const declaration = defineSettings({
  sections: [
    { id: 'donations-accounts', title: 'Akun donatur', description: 'Pendaftaran akun donatur dan penggalang.', order: 200 },
    { id: 'donations-campaign-pages', title: 'Halaman kampanye', description: 'Tampilan bawaan halaman kampanye. Setiap kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.', order: 210 },
    { id: 'donations-embeds', title: 'Embed', description: 'Daftar kampanye dan potongan halaman yang bisa dipasang di situs lain sebagai iframe.', order: 215 },
    { id: 'donations-proof', title: 'Social proof & tombol donasi', description: 'Kartu “baru saja berdonasi” dan tombol ajakan berdonasi di halaman publik. Isinya selalu donasi lunas yang nyata, dan nama donatur anonim tetap “Hamba Allah”.', order: 216 },
    { id: 'donations-tracking', title: 'Pelacakan & analitik', description: 'Pixel Meta, TikTok, dan Google Tag Manager yang opsional di halaman publik. Skrip pihak ketiga hanya dimuat setelah pengunjung setuju, dan halaman invoice/kuitansi pribadi tidak pernah memuatnya.', order: 217 },
    { id: 'donations-receipts', title: 'Kuitansi', description: 'Tampilan kuitansi publik di /kuitansi/<nomor invoice> yang dibuka lewat kode QR dan bisa dicetak atau diunduh dari browser.', order: 220 },
  ],
  settings: {
    'donations.signupOpen': {
      section: 'donations-accounts', type: 'boolean', label: 'Pendaftaran akun', default: false, public: true,
      description: 'Izinkan donatur dan penggalang membuat akun sendiri di /daftar. Donasi tanpa akun tetap bisa.',
    },
    'donations.signupConsent': {
      section: 'donations-accounts', type: 'textarea', label: 'Persetujuan saat mendaftar', default: '', maxLength: 500, public: true,
      description: 'Jika diisi, pendaftar harus mencentang pernyataan ini. Kosongkan bila tidak perlu.',
    },
    'donations.csWhatsapp': {
      section: 'donations-accounts', type: 'text', label: 'Nomor WhatsApp organisasi', default: '', maxLength: 24,
      description: 'Nomor WhatsApp yang menerima kode verifikasi member (kode dikirim member dari WhatsApp-nya sendiri). Format bebas, misalnya 0812-3456-7890. Kosongkan untuk menutup verifikasi nomor.',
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
    'donations.embedOrigins': {
      section: 'donations-embeds', type: 'textarea', label: 'Origin yang boleh memasang embed', default: '', maxLength: 500, public: true,
      description: 'Satu origin per baris, misalnya https://yayasan.org. Hanya halaman dari origin ini yang boleh menampilkan embed; origin lain ditolak peramban. Kosongkan berarti hanya situs ini.',
    },
    'donations.proofEnabled': {
      section: 'donations-proof', type: 'boolean', label: 'Tampilkan social proof', default: false, public: true,
      description: 'Kartu kecil berisi donasi yang baru lunas, tampil di halaman publik setelah beberapa detik. Kampanye bisa mematikannya sendiri lewat Pengaturan → Distribusi.',
    },
    'donations.proofText': {
      section: 'donations-proof', type: 'text', label: 'Kalimat social proof', default: '{nama} baru saja berdonasi {nominal} untuk {kampanye}', maxLength: 200, public: true,
      description: 'Gunakan {nama}, {nominal} dan {kampanye}. Nama donatur anonim diganti “Hamba Allah”, dan nominal adalah donasi pokok tanpa kode unik.',
    },
    'donations.proofStyle': {
      section: 'donations-proof', type: 'select', label: 'Gaya kartu', default: 'toast', public: true,
      options: PROOF_STYLES.map(style => ({ value: style.value, label: style.label })),
      description: 'Kartu melayang muncul lalu hilang sendiri; kartu berjudul punya kepala dan tombol tutup; satu baris berjalan memakai satu baris di tepi bawah.',
    },
    'donations.proofPosition': {
      section: 'donations-proof', type: 'select', label: 'Posisi kartu', default: 'bottom-left', public: true,
      options: PROOF_POSITIONS.map(position => ({ value: position.value, label: position.label })),
      description: 'Sudut tempat kartu social proof muncul. Di layar ponsel kartu selalu selebar layar di tepi bawah.',
    },
    'donations.proofDelay': {
      section: 'donations-proof', type: 'number', label: 'Jeda sebelum kartu pertama (detik)', default: 12, min: 3, max: 120, integer: true, public: true,
      description: 'Berapa lama pengunjung membaca halaman sebelum kartu pertama muncul.',
    },
    'donations.proofInterval': {
      section: 'donations-proof', type: 'number', label: 'Jeda antar kartu (detik)', default: 20, min: 5, max: 300, integer: true, public: true,
      description: 'Setelah kartu hilang, jarak ke kartu berikutnya. Tidak ada kartu yang dipaksakan bila donasi lunas belum ada.',
    },
    'donations.ctaMode': {
      section: 'donations-proof', type: 'select', label: 'Tombol ajakan berdonasi', default: 'fixed', public: true,
      options: CTA_MODES.map(mode => ({ value: mode.value, label: mode.label })),
      description: 'Bar mengikuti layar: tombol donasi menempel di bawah. Di dalam halaman: hanya di kotak donasi. Popup: tombol membuka formulir di atas halaman.',
    },
    'donations.whatsappButton': {
      section: 'donations-proof', type: 'text', label: 'Tombol WhatsApp melayang', default: '', maxLength: 24, public: true,
      description: 'Nomor WhatsApp yang dihubungi tombol melayang di halaman publik. Kosongkan untuk menyembunyikannya.',
    },
    'donations.whatsappButtonText': {
      section: 'donations-proof', type: 'text', label: 'Teks gelembung WhatsApp', default: 'Butuh bantuan?', maxLength: 60, public: true,
      description: 'Kalimat kecil di samping tombol WhatsApp melayang. Kosongkan bila tidak perlu.',
    },
    'donations.metaPixelId': {
      section: 'donations-tracking', type: 'text', label: 'Meta Pixel ID', default: '', maxLength: 32, public: true,
      description: 'ID pixel Facebook/Instagram, angka saja. Kosongkan untuk mematikan pelacakan Meta di halaman publik.',
    },
    'donations.tiktokPixelId': {
      section: 'donations-tracking', type: 'text', label: 'TikTok Pixel ID', default: '', maxLength: 32, public: true,
      description: 'ID pixel TikTok, huruf dan angka. Kosongkan untuk mematikan pelacakan TikTok.',
    },
    'donations.gtmId': {
      section: 'donations-tracking', type: 'text', label: 'Google Tag Manager', default: '', maxLength: 32, public: true,
      description: 'ID kontainer GTM berbentuk GTM-XXXXXX. Kosongkan bila tidak dipakai.',
    },
    'donations.trackingConsent': {
      section: 'donations-tracking', type: 'boolean', label: 'Minta persetujuan dulu', default: true, public: true,
      description: 'Jika menyala, tidak ada skrip pelacak yang dimuat sebelum pengunjung menekan “Setuju”. Jika dimatikan, pelacak langsung dimuat; tanggung jawab hukumnya ada pada organisasi.',
    },
    'donations.trackingConsentText': {
      section: 'donations-tracking', type: 'textarea', label: 'Kalimat persetujuan', default: 'Kami memakai cookie analitik untuk mengetahui halaman dan kampanye mana yang paling membantu. Boleh kami aktifkan?', maxLength: 300, public: true,
      description: 'Teks pada panel persetujuan di halaman publik. Sebutkan bahwa pelacakan bisa ditolak tanpa memengaruhi donasi.',
    },
    'donations.metaCapiToken': {
      section: 'donations-tracking', type: 'text', label: 'Token Conversion API Meta', default: '', maxLength: 300,
      description: 'Token akses Conversions API. Disimpan hanya di server dan tidak pernah dikirim ke peramban; kosongkan untuk memakai pixel peramban saja.',
    },
    'donations.metaCapiTestCode': {
      section: 'donations-tracking', type: 'text', label: 'Kode uji Conversions API', default: '', maxLength: 40,
      description: 'Kosongkan di produksi. Isi kode uji dari Events Manager agar event server masuk ke daftar uji, bukan ke data sungguhan.',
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
