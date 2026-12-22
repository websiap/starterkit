import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{
    id: 'keepit', title: 'Pembacaan halaman', order: 200,
    description: 'Setiap tautan dibaca langsung lebih dulu. Browser hanya dipakai bila situs menolak, terus gagal, atau halamannya kosong tanpa JavaScript.',
  }, {
    id: 'keepit-ai', title: 'AI', order: 210,
    description: 'Tag otomatis, ringkasan, dan pencarian menurut makna. Isi bookmark, gambar, dan PDF dikirim ke Workers AI di akun Cloudflare Anda; catatan pribadi pada bookmark tidak ikut dikirim.',
  }],
  settings: {
    'keepit.renderer': {
      section: 'keepit', type: 'select', label: 'Browser cadangan', default: 'off',
      options: [{ value: 'off', label: 'Tidak dipakai' }, { value: 'cloudflare', label: 'Cloudflare Browser Run' }],
      description: 'Paket gratis Cloudflare memberi 10 menit waktu browser per hari. Paket berbayar bisa menagih kelebihannya.',
    },
    'keepit.rendersPerDay': {
      section: 'keepit', type: 'number', label: 'Batas halaman per hari', default: 50, min: 1, max: 1000, integer: true,
      description: 'Dihitung per hari UTC, untuk semua pengguna. Tautan hasil impor tidak memakai browser.',
    },
    'keepit.ai': {
      section: 'keepit-ai', type: 'boolean', label: 'Pakai AI', default: false, public: true,
      description: 'Setiap orang bisa mematikan tag atau ringkasan otomatis untuk dirinya di aplikasi. Bookmark lama diproses dari halaman AI.',
    },
    'keepit.aiPerDay': {
      section: 'keepit-ai', type: 'number', label: 'Batas panggilan per hari', default: 1000, min: 1, max: 10000, integer: true,
      description: 'Dihitung per hari UTC, untuk semua pengguna. Paket gratis Cloudflare memberi 10.000 neuron per hari, cukup untuk kira-kira 1.000 panggilan; bila habis, sisanya menunggu besok. Paket berbayar menagih kelebihannya.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
