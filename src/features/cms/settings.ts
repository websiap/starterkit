// The CMS options an admin may change.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'cms', title: 'Untuk pengembang', description: 'Layar teknis di balik isi situs.', order: 90 }],
  settings: {
    'cms.advanced': {
      section: 'cms',
      type: 'boolean',
      label: 'Mode lanjutan',
      description: 'Menampilkan Tipe konten, Template, dan Migrasi skema di menu. Hanya menyembunyikan atau menampilkan layar, tidak mengubah hak siapa pun.',
      default: false,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
