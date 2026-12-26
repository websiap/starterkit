// Store settings. Payment settings are edited on /admin/settings/payment (hidden here); the time zone on the starter's
// settings page. Duitku's keys are a visible section, since only the settings API stores an encrypted secret; the
// payment page edits that same section through it. Pure: the admin bundle and the Durable Object both import this file.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { isAddress } from '@/features/mail/contract'
import { GOOGLE_ID, META_ID, TRACKING_MODES } from './tracking'

export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' },
  { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' },
  { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' },
]

const declaration = defineSettings({
  sections: [
    { id: 'kios', title: 'Toko', description: 'Pengaturan umum toko.', order: 50 },
    {
      id: 'kios-duitku', title: 'Pembayaran Online (Duitku)', order: 51, toggle: 'kios.online',
      description: 'QRIS, virtual account, dan e-wallet lewat akun Duitku Anda. Uji koneksi di menu Pembayaran.',
    },
    {
      id: 'kios-tracking', title: 'Pelacakan iklan', order: 52,
      description: 'Kunjungan dan pembelian untuk Meta dan Google. Halaman pesanan dan Area Pembeli tidak pernah dilacak. Angkanya bisa lebih rendah dari Statistik.',
    },
  ],
  settings: {
    'kios.timezone': {
      section: 'kios', type: 'select', label: 'Zona waktu', default: 'Asia/Jakarta', options: TIMEZONES,
      description: 'Dipakai untuk nomor pesanan, tanggal pesanan, dan statistik.',
    },
    'kios.noticeEmail': {
      section: 'kios', type: 'text', label: 'Email pemberitahuan toko', default: '', maxLength: 254,
      validate: (value) => (!value || isAddress(value) ? null : 'Isi satu alamat email yang valid.'),
      description: 'Pemberitahuan pesanan baru dan laporan transfer dikirim ke alamat ini. Jika kosong, dikirim ke email di profil setiap admin.',
    },
    'kios.online': { section: 'kios-duitku', type: 'boolean', label: 'Terima pembayaran online', default: false,
      description: 'Ditawarkan di checkout setelah merchant code dan API key tersimpan, untuk total minimal Rp10.000.' },
    'kios.duitkuMerchantCode': {
      section: 'kios-duitku', type: 'text', label: 'Merchant code', default: '', maxLength: 20, pattern: /^[A-Za-z0-9]*$/,
      description: 'Dari dasbor Duitku, menu Proyek Saya.',
    },
    'kios.duitkuApiKey': {
      section: 'kios-duitku', type: 'secret', label: 'API key', maxLength: 128, clearOn: ['kios.duitkuMerchantCode'],
      description: 'API key proyek yang sama. Disimpan terenkripsi; nilai yang tersimpan tidak ditampilkan kembali.',
    },
    'kios.duitkuMode': {
      section: 'kios-duitku', type: 'select', label: 'Mode', default: 'sandbox',
      options: [{ value: 'sandbox', label: 'Sandbox (uji coba)' }, { value: 'production', label: 'Produksi (uang sungguhan)' }],
      description: 'Sandbox dan produksi punya merchant code dan API key masing-masing.',
    },
    'kios.metaPixelId': {
      section: 'kios-tracking', type: 'text', label: 'Meta Pixel ID', default: '', maxLength: 40,
      validate: (value) => (!value || META_ID.test(value) ? null : 'Meta Pixel ID hanya angka, 6 sampai 20 digit.'),
      description: 'Dari Meta Events Manager. Kosongkan untuk tidak memakai Meta Pixel. Biarkan "Automatic advanced matching" di Events Manager tetap mati: fitur itu bisa membaca isian formulir pembeli.',
    },
    'kios.googleId': {
      section: 'kios-tracking', type: 'text', label: 'Google Analytics ID', default: '', maxLength: 40,
      validate: (value) => (!value || GOOGLE_ID.test(value) ? null : 'Gunakan ID berformat G-XXXXXXXXXX.'),
      description: 'ID pengukuran GA4. Kosongkan untuk tidak memakai Google Analytics.',
    },
    'kios.trackingMode': {
      section: 'kios-tracking', type: 'select', label: 'Kapan pelacakan dimulai', default: 'ask',
      options: Object.entries(TRACKING_MODES).map(([value, label]) => ({ value, label })),
      description: 'Langsung berarti Meta dan Google menerima data kunjungan sebelum pengunjung diminta izin; menjelaskannya kepada pengunjung menjadi tanggung jawab Anda.',
    },
    'kios.uniqueCode': { section: 'kios', type: 'boolean', label: 'Kode unik transfer', default: true, hidden: true },
    'kios.expiryHours': { section: 'kios', type: 'number', label: 'Batas waktu bayar (jam)', default: 24, min: 1, max: 168, integer: true, hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
