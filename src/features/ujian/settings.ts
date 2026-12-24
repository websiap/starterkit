// SPEC 4: the kind of institution, its place, and its clock. The name is the starter's "Nama situs". Pure.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { KINDS, ZONES } from './kinds'

const declaration = defineSettings({
  sections: [{ id: 'ujian', title: 'Lembaga', description: 'Mengatur sebutan dan bawaan ujian baru. Ujian dan data yang sudah ada tidak berubah.', order: 5 }],
  settings: {
    'ujian.kind': { section: 'ujian', type: 'select', label: 'Jenis lembaga', default: 'school', public: true, options: Object.entries(KINDS).map(([value, kind]) => ({ value, label: kind.label })) },
    'ujian.city': { section: 'ujian', type: 'text', label: 'Kota', description: 'Tampil di halaman ujian dan kepala dokumen cetak.', default: '', maxLength: 60, public: true },
    'ujian.timezone': { section: 'ujian', type: 'select', label: 'Zona waktu', description: 'Jadwal sesi ditulis dan ditampilkan dalam waktu ini.', default: 'WIB', public: true, options: Object.entries(ZONES).map(([value, zone]) => ({ value, label: `${value} (${zone.where})` })) },
    'ujian.ready': { section: 'ujian', type: 'boolean', label: 'Pengaturan awal selesai', default: false, public: true, hidden: true },
    'ujian.sample': { section: 'ujian', type: 'text', label: 'Contoh', description: 'Bank dan ujian contoh (JSON).', default: '', maxLength: 100, hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
