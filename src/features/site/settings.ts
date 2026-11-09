// Settings of the public site. This feature has no other code yet.
import { APP_NAME } from '@/app.config'
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'site', title: 'Situs', description: 'Tampilan umum situs.', order: 0 }],
  settings: {
    'site.title': {
      section: 'site',
      type: 'text',
      label: 'Nama situs',
      description: 'Tampil di header, footer, dan judul halaman publik.',
      default: APP_NAME,
      required: true,
      maxLength: 80,
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
