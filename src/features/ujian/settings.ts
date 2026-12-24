// SPEC 4: the kind of institution, its place, and its clock. The name is the starter's "Nama situs". Pure.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { KINDS, ZONES } from './kinds'

const declaration = defineSettings({
  sections: [{ id: 'ujian', title: 'Lembaga', description: 'Mengatur sebutan dan bawaan ujian baru. Ujian dan data yang sudah ada tidak berubah.', order: 5 },
    { id: 'ujian-ai', title: 'Bantuan AI', description: 'Membuat soal dari materi dan menyarankan nilai uraian. Perlu akun dan kunci API dari penyedia AI, yang menagih pemakaiannya langsung kepadamu. Materi dan isi jawaban dikirim ke penyedia itu, tanpa nama dan nomor peserta.', order: 6, toggle: 'ujian.aiOn' }],
  settings: {
    'ujian.kind': { section: 'ujian', type: 'select', label: 'Jenis lembaga', default: 'school', public: true, options: Object.entries(KINDS).map(([value, kind]) => ({ value, label: kind.label })) },
    'ujian.city': { section: 'ujian', type: 'text', label: 'Kota', description: 'Tampil di halaman ujian dan kepala dokumen cetak.', default: '', maxLength: 60, public: true },
    'ujian.timezone': { section: 'ujian', type: 'select', label: 'Zona waktu', description: 'Jadwal sesi ditulis dan ditampilkan dalam waktu ini.', default: 'WIB', public: true, options: Object.entries(ZONES).map(([value, zone]) => ({ value, label: `${value} (${zone.where})` })) },
    'ujian.aiOn': { section: 'ujian-ai', type: 'boolean', label: 'Pakai bantuan AI', description: 'Tombolnya muncul setelah penyedia, model, dan kunci API terisi.', default: false },
    'ujian.aiProvider': { section: 'ujian-ai', type: 'select', label: 'Penyedia', default: 'anthropic', options: [{ value: 'anthropic', label: 'Anthropic (Claude)' }, { value: 'openai', label: 'OpenAI (ChatGPT)' }, { value: 'google', label: 'Google (Gemini)' }, { value: 'xai', label: 'xAI (Grok)' }, { value: 'other', label: 'Lainnya (seperti OpenAI)' }] },
    'ujian.aiUrl': { section: 'ujian-ai', type: 'text', label: 'Alamat API', description: 'Hanya untuk penyedia Lainnya. Contoh: https://alamat-penyedia/v1', default: '', validate: value => !value || /^https:\/\/[^\s/]+\.[^\s]+$/.test(value) ? null : 'Tulis alamat yang diawali https://.' },
    'ujian.aiModel': { section: 'ujian-ai', type: 'text', label: 'Model', description: 'Nama model persis seperti di situs penyedianya. Contoh untuk Anthropic: claude-sonnet-5-6', default: '', maxLength: 100 },
    'ujian.aiKey': { section: 'ujian-ai', type: 'secret', label: 'Kunci API', description: 'Disimpan terenkripsi dan tidak pernah ditampilkan lagi.', clearOn: ['ujian.aiProvider', 'ujian.aiUrl'] },
    'ujian.ready': { section: 'ujian', type: 'boolean', label: 'Pengaturan awal selesai', default: false, public: true, hidden: true },
    'ujian.sample': { section: 'ujian', type: 'text', label: 'Contoh', description: 'Bank dan ujian contoh (JSON).', default: '', maxLength: 100, hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
