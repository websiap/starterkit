// What an admin may change about the community (docs/urunjawab/SPEC.md, sections 8 and 9). Pure: the admin bundle and
// the Durable Object both import this file.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { parseThresholds } from './contract'

const declaration = defineSettings({
  sections: [
    { id: 'urunjawab-reputation', title: 'Reputasi', order: 10, toggle: 'urunjawab.reputation', description: 'Poin dari suara dan jawaban yang diterima, serta hak yang terbuka di tiap tingkat.' },
    { id: 'urunjawab-turnstile', title: 'Turnstile', order: 20, description: 'Menahan bot. Verifikasi hanya diminta dari akun yang belum disetujui. Isi kedua kunci dari dasbor Cloudflare Turnstile; kosongkan site key untuk mematikannya.' },
  ],
  settings: {
    'urunjawab.reputation': {
      section: 'urunjawab-reputation', type: 'boolean', label: 'Poin dan tingkat', default: true, public: true,
      description: 'Saat mati, poin tidak tampil dan semua anggota yang disetujui boleh memberi suara turun dan membuat tag. Poin tetap dihitung.',
    },
    // One setting, not three: the starter checks each setting alone, and these are only right together.
    'urunjawab.levels': {
      section: 'urunjawab-reputation', type: 'text', label: 'Ambang tingkat', default: '50, 250, 1000', required: true, maxLength: 30,
      description: 'Poin mulai tingkat Aktif, Tepercaya, dan Penjaga, dipisah koma.',
      validate: value => parseThresholds(value) ? null : 'Ambang tingkat harus berurutan naik.',
    },
    'urunjawab.turnstileSiteKey': {
      section: 'urunjawab-turnstile', type: 'text', label: 'Site key', default: '', maxLength: 64, public: true,
      description: 'Tampil di form bertanya dan menjawab.',
    },
    'urunjawab.turnstileSecret': {
      section: 'urunjawab-turnstile', type: 'secret', label: 'Secret key', maxLength: 128, clearOn: ['urunjawab.turnstileSiteKey'],
      description: 'Diperiksa di server. Disimpan terenkripsi; nilai yang tersimpan tidak ditampilkan kembali.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
