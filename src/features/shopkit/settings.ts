// Store settings. All are edited on Shopkit's own pages (Pengaturan > General, like Berdu), not on the starter's
// settings page, so they are hidden there; except Captcha Checkout and Duitku, which use that page for their encrypted secrets. Pure: the admin bundle and the Durable Object both import this file.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { ABANDONED_REMINDER, EXPIRE_AFTER, EXPIRY_WARNING, INVOICE_FORMAT_OPTIONS, OUT_OF_STOCK, REDUCE_STOCK_ON, TIMEZONES, UNPAID_REMINDER } from './contract'
import { DEFAULT_REGION_SOURCE } from './region-data'
import { WEIGHT_ROUNDING } from './shipping'
import { GOOGLE_ID, META_ID, TIKTOK_ID, TRACKING_MODES } from './tracking'
import { UNIQUE_CODE_MODES } from './payment'
import { VERIFICATION } from './feed'

const section = 'shopkit'

const declaration = defineSettings({
  sections: [
    { id: section, title: 'Toko', order: 50 },
    {
      id: 'shopkit-captcha', title: 'Captcha Checkout (Cloudflare Turnstile)', order: 51,
      description: 'Menahan bot yang membuat pesanan palsu. Isi kedua kunci dari dasbor Cloudflare Turnstile; kosongkan site key untuk mematikannya.',
    },
    {
      id: 'shopkit-duitku', title: 'Pembayaran Online (Duitku)', order: 52,
      description: 'Kunci untuk menerima QRIS, virtual account, dan e-wallet. Aktifkan metodenya dan uji koneksi di Pengaturan > Pembayaran.',
    },
  ],
  settings: {
    'shopkit.duitkuMerchantCode': {
      section: 'shopkit-duitku', type: 'text', label: 'Merchant code', default: '', maxLength: 20, pattern: /^[A-Za-z0-9]*$/,
      description: 'Dari dasbor Duitku, menu Proyek Saya.',
    },
    'shopkit.duitkuApiKey': {
      section: 'shopkit-duitku', type: 'secret', label: 'API key', maxLength: 128, clearOn: ['shopkit.duitkuMerchantCode'],
      description: 'API key proyek yang sama. Disimpan terenkripsi; nilai yang tersimpan tidak ditampilkan kembali.',
    },
    'shopkit.duitkuMode': {
      section: 'shopkit-duitku', type: 'select', label: 'Mode', default: 'sandbox',
      options: [{ value: 'sandbox', label: 'Sandbox (uji coba)' }, { value: 'production', label: 'Produksi (uang sungguhan)' }],
      description: 'Sandbox dan produksi punya merchant code dan API key masing-masing.',
    },
    'shopkit.online': { section, type: 'boolean', label: 'Pembayaran Online', default: false, hidden: true },
    'shopkit.turnstileSiteKey': {
      section: 'shopkit-captcha', type: 'text', label: 'Site key', default: '', maxLength: 64, public: true,
      description: 'Tampil di halaman checkout. Kunci uji Cloudflare 1x00000000000000000000AA selalu lolos.',
    },
    'shopkit.turnstileSecret': {
      section: 'shopkit-captcha', type: 'secret', label: 'Secret key', maxLength: 128, clearOn: ['shopkit.turnstileSiteKey'],
      description: 'Diperiksa di server setiap pesanan dibuat. Disimpan terenkripsi; nilai yang tersimpan tidak ditampilkan kembali.',
    },
    'shopkit.timezone': { section, type: 'select', label: 'Zona Waktu', default: 'Asia/Jakarta', options: TIMEZONES, hidden: true },
    'shopkit.storeAddress': { section, type: 'textarea', label: 'Alamat', default: '', maxLength: 500, hidden: true },
    'shopkit.storeDistrict': {
      section, type: 'text', label: 'Kecamatan', default: '', maxLength: 8, hidden: true,
      validate: (value) => (value && !/^\d{2}\.\d{2}\.\d{2}$/.test(value) ? 'Pilih kecamatan dari daftar.' : null),
    },
    'shopkit.regionSource': {
      section, type: 'text', label: 'Sumber data wilayah', default: DEFAULT_REGION_SOURCE, maxLength: 200, hidden: true,
      validate: (value) => (/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.~-]+)*$/i.test(value) ? null : 'Alamat harus berupa https://… tanpa garis miring di akhir.'),
    },
    'shopkit.weightRounding': { section, type: 'select', label: 'Pembulatan berat', default: 'ceil', options: WEIGHT_ROUNDING, hidden: true },
    'shopkit.pickup': { section, type: 'boolean', label: 'Ambil di Toko', default: false, hidden: true },
    'shopkit.pickupNote': { section, type: 'text', label: 'Catatan Ambil di Toko', default: '', maxLength: 300, hidden: true },
    'shopkit.bankTransfer': { section, type: 'boolean', label: 'Transfer Bank', default: true, hidden: true },
    'shopkit.transferInstructions': { section, type: 'text', label: 'Instruksi transfer', default: '', maxLength: 1000, hidden: true },
    'shopkit.uniqueCode': { section, type: 'select', label: 'Kode Unik', default: 'add', options: UNIQUE_CODE_MODES, hidden: true },
    'shopkit.uniqueCodeMax': { section, type: 'number', label: 'Nilai maksimal kode unik', default: 999, min: 1, max: 999, integer: true, hidden: true },
    'shopkit.cod': { section, type: 'boolean', label: 'Bayar di Tempat', default: false, hidden: true },
    'shopkit.codNote': { section, type: 'text', label: 'Catatan Bayar di Tempat', default: '', maxLength: 300, hidden: true },
    'shopkit.storePostalCode': {
      section, type: 'text', label: 'Kode Pos', default: '', maxLength: 5, hidden: true,
      validate: (value) => (value && !/^\d{5}$/.test(value) ? 'Kode pos terdiri dari 5 angka.' : null),
    },
    'shopkit.storePhone': {
      section, type: 'text', label: 'Telepon', default: '', maxLength: 30, hidden: true,
      validate: (value) => (/^[0-9+()\- ]*$/.test(value) ? null : 'Telepon hanya berisi angka, spasi, +, -, dan tanda kurung.'),
    },
    'shopkit.outOfStock': { section, type: 'select', label: 'Setelah stok habis', default: 'keep', options: OUT_OF_STOCK, hidden: true },
    'shopkit.reduceStockOn': { section, type: 'select', label: 'Kurangi stok ketika', default: 'checkout', options: REDUCE_STOCK_ON, hidden: true },
    'shopkit.expireAfter': { section, type: 'select', label: 'Expired Setelah', default: '20160', options: EXPIRE_AFTER, hidden: true },
    'shopkit.expiryWarning': { section, type: 'select', label: 'Peringatan Expired', default: '10080', options: EXPIRY_WARNING, hidden: true },
    'shopkit.invoicePrefix': {
      section, type: 'text', label: 'Prefix', default: '', maxLength: 10, hidden: true,
      validate: (value) => (/^[A-Za-z0-9_-]*$/.test(value) ? null : 'Prefix hanya berisi huruf, angka, - dan _.'),
    },
    'shopkit.invoiceFormat': { section, type: 'select', label: 'Format', default: 'YYMMDD000001', options: INVOICE_FORMAT_OPTIONS, hidden: true },
    'shopkit.invoiceStart': { section, type: 'number', label: 'Nomor mulai', default: 1, min: 1, max: 999_999_999, integer: true, hidden: true },
    'shopkit.unpaidReminder': { section, type: 'select', label: 'Kirim Pengingat (1)', default: 'never', options: UNPAID_REMINDER, hidden: true },
    // Pendaftaran Reseller is open (its page and the footer link). Public: the footer reads it. Edited on Reseller > Formulir.
    'shopkit.abandonedReminder': { section, type: 'select', label: 'Email Checkout Tertinggal', default: '180', options: ABANDONED_REMINDER, hidden: true },
    // Pre Order is offered at all. Public: the storefront and the product form read it. Off keeps products' estimates.
    'shopkit.preorder': { section, type: 'boolean', label: 'Pre Order', default: false, hidden: true, public: true },
    // PO List (reseller groups list quantities first, pay later). Public: the admin sidebar reads it. Off keeps its data.
    'shopkit.poList': { section, type: 'boolean', label: 'PO List', default: false, hidden: true, public: true },
    // Rating & Review (review.ts). Public: the admin tabs read it. Off hides everything and keeps the reviews.
    'shopkit.reviews': { section, type: 'boolean', label: 'Rating & Review', default: false, hidden: true, public: true },
    // Product variations in admin UI. Public: admin product, inventory, report, and bundle pages read it. Off keeps existing variations.
    'shopkit.variations': { section, type: 'boolean', label: 'Variasi produk', default: true, hidden: true, public: true },
    // Apps > Pelacakan. Not public: only pages that may run tags carry them (storePage).
    'shopkit.metaPixelId': {
      section, type: 'text', label: 'Facebook Pixel ID', default: '', maxLength: 40, hidden: true,
      validate: (value) => (!value || META_ID.test(value) ? null : 'Facebook Pixel ID hanya angka, 6 sampai 20 digit.'),
    },
    'shopkit.tiktokPixelId': {
      section, type: 'text', label: 'Tiktok Pixel ID', default: '', maxLength: 40, hidden: true,
      validate: (value) => (!value || TIKTOK_ID.test(value) ? null : 'Tiktok Pixel ID hanya huruf besar dan angka, 10 sampai 32 karakter.'),
    },
    'shopkit.googleId': {
      section, type: 'text', label: 'Google Analytics ID', default: '', maxLength: 40, hidden: true,
      validate: (value) => (!value || GOOGLE_ID.test(value) ? null : 'Gunakan ID berformat G-XXXXXXXXXX.'),
    },
    'shopkit.trackingMode': {
      section, type: 'select', label: 'Kapan pelacakan dimulai', default: 'ask', hidden: true,
      options: [{ value: 'ask', label: TRACKING_MODES.ask }, { value: 'direct', label: TRACKING_MODES.direct }],
    },
    // Apps > Google Merchant (feeds.ts). Not public: whoever has the token can read the feed.
    'shopkit.feed': { section, type: 'boolean', label: 'Google Merchant', default: false, hidden: true },
    'shopkit.feedToken': { section, type: 'text', label: 'Alamat feed', default: '', maxLength: 32, hidden: true },
    'shopkit.googleVerification': {
      section, type: 'text', label: 'Kode verifikasi Google', default: '', maxLength: 100, hidden: true,
      validate: (value) => (!value || VERIFICATION.test(value) ? null : 'Tempel kode dari Google, atau seluruh tag <meta>-nya.'),
    },
    'shopkit.resellerSignup': { section, type: 'boolean', label: 'Pendaftaran Reseller', default: false, hidden: true, public: true },
    // Paket B: arrival assumption and waiting period for points and affiliate commissions (settle.ts).
    'shopkit.arrivalDays': { section, type: 'number', label: 'Anggap sampai setelah', default: 14, min: 3, max: 60, integer: true, hidden: true },
    'shopkit.waitDays': { section, type: 'number', label: 'Masa tunggu', default: 7, min: 0, max: 60, integer: true, hidden: true },
    // Paket B stage 1: Loyalty points (points.ts). All hidden; edited on Apps > Poin Loyalitas (16d).
    'shopkit.points': { section, type: 'boolean', label: 'Poin Loyalitas', default: false, hidden: true },
    'shopkit.pointsFrom': { section, type: 'text', label: 'Hitung belanja sejak', default: '', maxLength: 10, hidden: true },
    'shopkit.pointsFor': { section, type: 'text', label: 'Siapa yang mendapat poin', default: 'all', maxLength: 500, hidden: true },
    'shopkit.pointsPer': { section, type: 'number', label: 'Belanja per poin', default: 50_000, min: 1_000, max: 100_000_000, integer: true, hidden: true },
    'shopkit.pointsWhen': {
      section, type: 'select', label: 'Kapan poin bisa dipakai', default: 'arrived', hidden: true,
      options: [{ value: 'arrived', label: 'Setelah pesanan sampai' }, { value: 'paid', label: 'Begitu order Terbayar' }],
    },
    'shopkit.pointsYearly': { section, type: 'boolean', label: 'Masa berlaku per tahun', default: true, hidden: true },
    'shopkit.pointsUntil': { section, type: 'text', label: 'Berlaku sampai', default: '01-31', maxLength: 5, hidden: true },
    'shopkit.pointsOrigin': { section, type: 'text', label: 'Alamat toko untuk email poin', default: '', maxLength: 200, hidden: true },
    'shopkit.rewardSchedule': {
      section, type: 'select', label: 'Jadwal penukaran', default: 'always', hidden: true,
      options: [{ value: 'always', label: 'Kapan saja' }, { value: 'windows', label: 'Berdasarkan jadwal' }],
    },
    'shopkit.rewardYearMax': { section, type: 'number', label: 'Maksimal penukaran per tahun', default: 0, min: 0, max: 1000, integer: true, hidden: true },
    // Paket B stage 2: points into balance (points.ts / ledger.ts). Edited on Apps > Poin Loyalitas (16j).
    'shopkit.pointsUse': {
      section, type: 'select', label: 'Poin dipakai untuk', default: 'rewards', hidden: true,
      options: [{ value: 'rewards', label: 'Hadiah' }, { value: 'balance', label: 'Saldo' }, { value: 'both', label: 'Hadiah dan saldo' }],
    },
    'shopkit.pointsValue': { section, type: 'number', label: 'Nilai 1 poin (Rp)', default: 1_000, min: 1, max: 1_000_000, integer: true, hidden: true },
    'shopkit.pointsAutoBalance': { section, type: 'boolean', label: 'Langsung jadi saldo', default: false, hidden: true },
    // Paket B stage 2: Saldo Pelanggan (balance.ts). Hidden; edited on Apps > Saldo Pelanggan (16f).
    'shopkit.balance': { section, type: 'boolean', label: 'Saldo Pelanggan', default: false, hidden: true },
    'shopkit.balancePartial': { section, type: 'boolean', label: 'Izinkan pembayaran sebagian dengan saldo di checkout', default: true, hidden: true },
    'shopkit.balanceMonths': { section, type: 'number', label: 'Masa berlaku saldo (bulan)', default: 12, hidden: true },
    'shopkit.balanceOrigin': { section, type: 'text', label: 'Alamat toko untuk email saldo', default: '', hidden: true },
    // Paket B stage 3: Afiliasi (affiliates.ts). All hidden; non-public so zero trace while off (TC-30).
    'shopkit.affiliate': { section, type: 'boolean', label: 'Afiliasi', default: false, hidden: true },
    'shopkit.affiliateQuery': { section, type: 'text', label: 'Query Code afiliasi', default: 'affiliate', maxLength: 20, hidden: true },
    'shopkit.affiliateSep': {
      section, type: 'select', label: 'Pemisah Kode Kupon', default: '-', hidden: true,
      options: [{ value: '-', label: '-' }, { value: '_', label: '_' }, { value: '.', label: '.' }],
    },
    'shopkit.affiliateName': { section, type: 'text', label: 'Nama Afiliasi', default: 'Program Afiliasi', maxLength: 80, hidden: true },
    'shopkit.affiliateDays': { section, type: 'number', label: 'Masa Aktif (hari)', default: 30, min: 1, max: 365, integer: true, hidden: true },
    'shopkit.affiliateRate': { section, type: 'number', label: 'Komisi (%)', default: 10, min: 0.1, max: 90, hidden: true },
    'shopkit.affiliateReseller': { section, type: 'boolean', label: 'Hitung pembelian reseller', default: false, hidden: true },
    'shopkit.affiliateMinPayout': { section, type: 'number', label: 'Pembayaran Minimal', default: 50_000, min: 1, max: 100_000_000, integer: true, hidden: true },
    'shopkit.affiliatePayoutDay': { section, type: 'number', label: 'Tanggal Pencairan', default: 0, min: 0, max: 31, integer: true, hidden: true },
    'shopkit.affiliatePayoutMode': {
      section, type: 'select', label: 'Dibayar lewat', default: 'bank', hidden: true,
      options: [{ value: 'bank', label: 'Transfer bank' }, { value: 'balance', label: 'Saldo' }, { value: 'both', label: 'Transfer bank atau Saldo' }],
    },
    'shopkit.affiliateSignup': { section, type: 'boolean', label: 'Buka pendaftaran afiliasi', default: true, hidden: true },
    'shopkit.affiliateAutoApprove': { section, type: 'boolean', label: 'Setujui otomatis', default: false, hidden: true },
    'shopkit.affiliateOrigin': { section, type: 'text', label: 'Alamat toko untuk email afiliasi', default: '', hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
