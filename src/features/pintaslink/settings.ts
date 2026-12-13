// Public: every page already reads the public settings, so a redirect needs no extra read, and nothing here is secret.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const address = (value: string) => {
  if (!value) return null
  try { if (/^https?:$/.test(new URL(value).protocol)) return null } catch { /* not an address */ }
  return 'Isi alamat lengkap yang diawali https://.'
}

const declaration = defineSettings({
  sections: [{ id: 'pintaslink', title: 'Link pendek', order: 10 }],
  settings: {
    'pintaslink.baseUrl': {
      section: 'pintaslink', type: 'text', label: 'Domain link pendek', default: '', public: true, maxLength: 200,
      description: 'Misalnya https://go.contoh.id. Kosongkan untuk memakai alamat aplikasi ini. Mengubahnya membuat QR yang sudah dicetak tetap memakai domain lama.',
      validate: (value) => value && !/^https?:\/\/[^/?#\s@]+$/.test(value) ? 'Isi domain saja, misalnya https://go.contoh.id, tanpa garis miring di akhir.' : null,
    },
    'pintaslink.rootRedirect': {
      section: 'pintaslink', type: 'text', label: 'Tujuan halaman depan', default: '', public: true, maxLength: 2000,
      description: 'Ke mana pengunjung dibawa saat membuka domain tanpa kode. Kosongkan untuk halaman masuk.',
      validate: address,
    },
    'pintaslink.timezone': {
      section: 'pintaslink', type: 'select', label: 'Zona waktu statistik', default: 'Asia/Jakarta', public: true,
      description: 'Batas hari pada grafik. Hanya berlaku untuk kunjungan berikutnya.',
      options: [{ value: 'Asia/Jakarta', label: 'WIB (Jakarta)' }, { value: 'Asia/Makassar', label: 'WITA (Makassar)' }, { value: 'Asia/Jayapura', label: 'WIT (Jayapura)' }],
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
