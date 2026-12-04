// Options of the schoolpay plugin (SPEC 6.3, 6.6). None of them is a secret. Pure: no React, Hono or database imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { formatProblem } from './numbers'

const TOKENS = 'Kode: {YYYY} tahun, {YY} dua digit tahun, {MM} bulan, {NNNNNN} nomor urut (3 sampai 8 N). Nomor urut mulai lagi dari 1 setiap bulan bila ada {MM}, setiap tahun bila hanya ada tahun.'

const declaration = defineSettings({
  sections: [
    { id: 'schoolpay', title: 'Sekolah', description: 'Identitas sekolah, kuitansi, dan format nomor transaksi.', order: 300 },
  ],
  settings: {
    'schoolpay.schoolName': {
      section: 'schoolpay', type: 'text', label: 'Nama sekolah',
      description: 'Tampil di kuitansi dan laporan.',
      default: 'Nama Sekolah', required: true, maxLength: 100,
    },
    'schoolpay.schoolAddress': {
      section: 'schoolpay', type: 'textarea', label: 'Alamat sekolah',
      description: 'Tampil di kepala kuitansi.',
      default: '', maxLength: 300,
    },
    'schoolpay.receiptFooter': {
      section: 'schoolpay', type: 'textarea', label: 'Catatan kaki kuitansi',
      description: 'Teks di bagian bawah kuitansi.',
      default: 'Simpan kuitansi ini sebagai bukti pembayaran yang sah.', maxLength: 300,
    },
    'schoolpay.bankAccounts': {
      section: 'schoolpay', type: 'textarea', label: 'Rekening untuk transfer wali',
      description: 'Tampil di portal wali saat membayar lewat transfer. Satu rekening per baris, misalnya: BSI 7123456789 a.n. Yayasan Contoh.',
      default: '', maxLength: 600,
    },
    'schoolpay.timezone': {
      section: 'schoolpay', type: 'text', label: 'Zona waktu',
      description: 'Nama zona IANA, misalnya Asia/Jakarta. Menentukan tanggal transaksi hari ini.',
      default: 'Asia/Jakarta', required: true, maxLength: 64,
      validate: (value) => {
        try { new Intl.DateTimeFormat('en', { timeZone: value }); return null } catch { return 'Zona waktu tidak dikenal.' }
      },
    },
    'schoolpay.paymentNumberFormat': {
      section: 'schoolpay', type: 'text', label: 'Format nomor pembayaran',
      description: `Contoh TRX/{YYYY}/{MM}/{NNNNNN} menjadi TRX/2026/07/000001. ${TOKENS}`,
      default: 'TRX/{YYYY}/{MM}/{NNNNNN}', required: true, maxLength: 40, validate: formatProblem,
    },
    'schoolpay.savingsNumberFormat': {
      section: 'schoolpay', type: 'text', label: 'Format nomor tabungan',
      description: `Contoh TAB/{YYYY}/{MM}/{NNNNNN} menjadi TAB/2026/07/000001. ${TOKENS}`,
      default: 'TAB/{YYYY}/{MM}/{NNNNNN}', required: true, maxLength: 40, validate: formatProblem,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
