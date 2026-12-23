// Options of the bimbel plugin (SPEC section 3). None of them is a secret. Those that need a check against other
// data are `hidden`: the starter's settings form and API cannot write them, the plugin's own endpoints do (schedule.ts for
// lesson days, autobilling.ts, rules.ts for transfers and late fees), so a day with sessions cannot be turned off and the
// alarm is rescheduled.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

export const WEEKDAY_NAMES = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']

const declaration = defineSettings({
  sections: [
    { id: 'bimbel', title: 'Bimbel', description: 'Lembaga, kuota guru, hari belajar, dan tagihan otomatis.', order: 300 },
  ],
  settings: {
    'bimbel.businessName': {
      section: 'bimbel', type: 'text', label: 'Nama lembaga',
      description: 'Tampil di kwitansi dan pesan WhatsApp.',
      default: 'Lembaga Bimbingan Belajar', required: true, maxLength: 100,
    },
    'bimbel.receiptFooter': {
      section: 'bimbel', type: 'textarea', label: 'Catatan kaki kwitansi',
      description: 'Teks di bagian bawah kwitansi.',
      default: 'Terima kasih atas kepercayaan Anda.', maxLength: 300,
    },
    'bimbel.rounding': {
      section: 'bimbel', type: 'select', label: 'Pembulatan nominal',
      description: 'Prorata dan cicilan dibulatkan ke bawah ke kelipatan ini. Selisih cicilan masuk ke cicilan terakhir.',
      default: '1000', options: [{ value: '1', label: 'Tanpa pembulatan' }, { value: '100', label: 'Rp 100' }, { value: '500', label: 'Rp 500' }, { value: '1000', label: 'Rp 1.000' }],
    },
    'bimbel.teacherQuota': {
      section: 'bimbel', type: 'number', label: 'Kuota siswa per guru',
      description: 'Jumlah siswa aktif paling banyak untuk satu guru.',
      default: 6, min: 1, max: 20, integer: true,
    },
    'bimbel.qrWindowSeconds': {
      section: 'bimbel', type: 'number', label: 'Masa berlaku kode QR (detik)',
      description: 'Kode di layar kiosk berganti setiap sekian detik.',
      default: 30, min: 15, max: 120, integer: true,
    },
    'bimbel.timezone': {
      section: 'bimbel', type: 'text', label: 'Zona waktu',
      description: 'Nama zona IANA, misalnya Asia/Jakarta. Menentukan tanggal absensi dan jadwal tagihan otomatis.',
      default: 'Asia/Jakarta', required: true, maxLength: 64,
      validate: (value) => {
        try { new Intl.DateTimeFormat('en', { timeZone: value }); return null } catch { return 'Zona waktu tidak dikenal.' }
      },
    },
    'bimbel.weekdays': {
      section: 'bimbel', type: 'multiselect', label: 'Hari belajar',
      description: 'Sesi hanya boleh dibuat pada hari-hari ini. Hari yang masih punya sesi tidak dapat dimatikan. Diatur dari halaman Jadwal.',
      default: ['1', '2', '3', '4', '5', '6'], hidden: true,
      options: WEEKDAY_NAMES.slice(1).map((label, index) => ({ value: String(index + 1), label })),
      min: 1,
    },
    'bimbel.autoBilling': {
      section: 'bimbel', type: 'boolean', label: 'Buat tagihan otomatis',
      description: 'Bila aktif, tagihan bulan berjalan dibuat setiap bulan pada tanggal di bawah. Diatur dari halaman Tagihan.',
      default: true, hidden: true,
    },
    'bimbel.billingDay': {
      section: 'bimbel', type: 'number', label: 'Tanggal tagihan otomatis',
      description: 'Tanggal 1 sampai 28, agar setiap bulan punya tanggal itu.',
      default: 1, min: 1, max: 28, integer: true, hidden: true,
    },
    'bimbel.verifyTransfers': {
      section: 'bimbel', type: 'boolean', label: 'Verifikasi transfer',
      description: 'Bila aktif, transfer menunggu sampai dicocokkan dengan mutasi rekening. Diatur dari halaman Tagihan, Transfer & denda.',
      default: false, hidden: true,
    },
    'bimbel.transferInfo': {
      section: 'bimbel', type: 'textarea', label: 'Rekening tujuan',
      description: 'Bank dan nomor rekening, untuk pesan tagihan WhatsApp.',
      default: '', maxLength: 300, hidden: true,
    },
    'bimbel.uniqueCode': {
      section: 'bimbel', type: 'boolean', label: 'Kode unik',
      description: 'Bila aktif, nominal di pesan tagihan ditambah Rp 1 sampai 999 supaya transfernya mudah dikenali. Hanya bersama verifikasi transfer.',
      default: true, hidden: true,
    },
    'bimbel.uniqueCodePolicy': {
      section: 'bimbel', type: 'select', label: 'Uang dari kode unik',
      description: 'Masuk kas sebagai Pendapatan lain, atau masuk saldo siswa.',
      default: 'pendapatan', options: [{ value: 'pendapatan', label: 'Masuk kas, Pendapatan lain' }, { value: 'saldo', label: 'Masuk saldo siswa' }], hidden: true,
    },
    'bimbel.lateFee': {
      section: 'bimbel', type: 'number', label: 'Denda keterlambatan',
      description: 'Nominal denda untuk satu tagihan yang terlambat, dalam rupiah. 0 berarti tanpa denda.',
      default: 0, min: 0, integer: true, hidden: true,
    },
    'bimbel.graceDays': {
      section: 'bimbel', type: 'number', label: 'Masa tenggang denda (hari)',
      description: 'Dihitung setelah jatuh tempo.',
      default: 7, min: 0, max: 60, integer: true, hidden: true,
    },
    'bimbel.lateFeeSince': {
      section: 'bimbel', type: 'text', label: 'Denda aktif sejak',
      description: 'Tanggal denda dinyalakan. Tagihan yang jatuh tempo sebelumnya tidak kena denda.',
      default: '', maxLength: 10, hidden: true,
    },
    'bimbel.autoApplyBalance': {
      section: 'bimbel', type: 'boolean', label: 'Pakai saldo otomatis',
      description: 'Bila aktif, saldo siswa langsung dipakai untuk tagihan baru saat terbit.',
      default: true, hidden: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
