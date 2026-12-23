// Options of BukuWarga (SPEC 10). None is a secret. Pure: no React, Hono, or database imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { formatProblem } from './numbers'

const declaration = defineSettings({
  sections: [
    { id: 'bukuwarga', title: 'Komunitas', description: 'Identitas RT atau RW, rekening, dan pesan tagihan.', order: 10 },
    { id: 'bukuwarga-letters', title: 'Surat pengantar', description: 'Kepala surat dan nomor surat.', order: 20 },
  ],
  settings: {
    'bukuwarga.name': { section: 'bukuwarga', type: 'text', label: 'Nama komunitas', description: 'Tampil di kuitansi, laporan, dan link warga. Contoh: RT 07 Cempaka.', default: 'RT/RW Kita', required: true, maxLength: 80 },
    'bukuwarga.type': { section: 'bukuwarga', type: 'select', label: 'Jenis', default: 'RT', options: [{ value: 'RT', label: 'RT' }, { value: 'RW', label: 'RW' }] },
    'bukuwarga.address': { section: 'bukuwarga', type: 'textarea', label: 'Alamat', default: '', maxLength: 300 },
    'bukuwarga.timezone': {
      section: 'bukuwarga', type: 'select', label: 'Zona waktu', description: 'Menentukan tanggal hari ini.', default: 'Asia/Jakarta',
      options: [{ value: 'Asia/Jakarta', label: 'WIB' }, { value: 'Asia/Makassar', label: 'WITA' }, { value: 'Asia/Jayapura', label: 'WIT' }],
    },
    'bukuwarga.account': { section: 'bukuwarga', type: 'textarea', label: 'Rekening tujuan', description: 'Dilihat warga saat mengirim bukti transfer. Contoh: BSI 7123456789 a.n. Kas RT 07.', default: '', maxLength: 300 },
    'bukuwarga.billingMessage': {
      section: 'bukuwarga', type: 'textarea', label: 'Pesan tagihan', maxLength: 1000, required: true,
      description: 'Kode yang diganti otomatis: {nama}, {rumah}, {bulan}, {total}, {link}, {komunitas}.',
      default: 'Assalamu\'alaikum, {nama}. Tagihan rumah {rumah} untuk {bulan} masih tercatat {total}. Bila sudah membayar, mohon kabari kami. Rincian bisa dilihat di {link} dengan kode rumah. Terima kasih.\n{komunitas}',
    },
    'bukuwarga.ketua': { section: 'bukuwarga-letters', type: 'text', label: 'Nama ketua', description: 'Tampil di bawah tanda tangan surat.', default: '', maxLength: 100 },
    'bukuwarga.letterhead': { section: 'bukuwarga-letters', type: 'textarea', label: 'Kepala surat', description: 'Satu baris per baris kepala surat. Kosongkan untuk memakai nama dan alamat komunitas.', default: '', maxLength: 400 },
    'bukuwarga.letterFormat': {
      section: 'bukuwarga-letters', type: 'text', label: 'Format nomor surat', default: '{NNN}/SP/{YYYY}', required: true, maxLength: 40, validate: formatProblem,
      description: 'Kode: {NNN} nomor urut, {MM} bulan, {YYYY} tahun. Nomor urut mulai lagi setiap tahun.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
