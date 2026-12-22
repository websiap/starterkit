import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{
    id: 'keepit', title: 'Pembacaan halaman', order: 200,
    description: 'Setiap tautan dibaca langsung lebih dulu. Browser hanya dipakai bila situs menolak, terus gagal, atau halamannya kosong tanpa JavaScript.',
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
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
