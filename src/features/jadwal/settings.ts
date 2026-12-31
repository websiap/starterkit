// Settings of the timetable. The first run and the guided page write them too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const priority = (label: string, fallback: 'important' | 'veryImportant') => ({
  section: 'jadwal' as const, type: 'select' as const, label, default: fallback,
  options: [{ value: 'ignore' as const, label: 'Abaikan' }, { value: 'important' as const, label: 'Penting' }, { value: 'veryImportant' as const, label: 'Sangat penting' }],
})

const declaration = defineSettings({
  sections: [{ id: 'jadwal', title: 'Jadwal', order: 50 }],
  settings: {
    'jadwal.school': { section: 'jadwal', type: 'text', label: 'Nama sekolah', default: '', maxLength: 100 },
    'jadwal.city': { section: 'jadwal', type: 'text', label: 'Kota', default: '', maxLength: 100 },
    'jadwal.firstDay': {
      section: 'jadwal', type: 'select', label: 'Hari pertama', description: 'Hari yang tampil paling awal di jadwal.', default: '1',
      options: [{ value: '1', label: 'Senin' }, { value: '6', label: 'Sabtu' }, { value: '7', label: 'Ahad' }],
    },
    'jadwal.load': { section: 'jadwal', type: 'number', label: 'Beban satu guru', description: 'Jam mengajar seminggu, bila guru tidak punya beban sendiri.', default: 24, min: 1, max: 60, integer: true },
    'jadwal.travel': { section: 'jadwal', type: 'number', label: 'Waktu pindah lokasi', description: 'Menit yang dibutuhkan guru, bila sekolah punya lebih dari satu lokasi.', default: 15, min: 0, max: 240, integer: true },
    'jadwal.classGaps': priority('Kelas tidak punya jam kosong di tengah hari', 'veryImportant'),
    'jadwal.teacherGaps': priority('Jam kosong guru di antara pelajaran sedikit', 'important'),
    'jadwal.spread': priority('Pertemuan satu mapel tersebar dalam seminggu', 'important'),
    'jadwal.even': priority('Jumlah jam kelas merata tiap hari', 'important'),
    /** The sample school is loaded, so it can be taken out. */
    'jadwal.sample': { section: 'jadwal', type: 'boolean', label: 'Data contoh', default: false, hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
