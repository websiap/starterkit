import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'auth', title: 'Akun & Login', description: 'Aturan pembuatan akun.', order: 100 }],
  settings: {
    'auth.publicSignup': {
      section: 'auth',
      type: 'boolean',
      label: 'Pendaftaran publik',
      description: 'Izinkan siapa saja membuat akun member. Akun admin pertama selalu bisa dibuat.',
      default: false,
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
