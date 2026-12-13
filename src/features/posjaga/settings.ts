import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'posjaga', title: 'Instansi', description: 'Tampil di layar petugas dan di laporan.', order: 10 }],
  settings: {
    'posjaga.institution': { section: 'posjaga', type: 'text', label: 'Nama instansi', description: 'Contoh: Pondok Pesantren Al-Hikmah', default: '', maxLength: 100 },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
