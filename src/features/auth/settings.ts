import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'auth', title: 'Akun & Login', description: 'Aturan pembuatan akun.', order: 100 }],
  settings: {
    'auth.publicSignup': {
      section: 'auth',
      type: 'boolean',
      label: 'Pendaftaran publik',
      description: 'Tidak tersedia: akun anggota dibuat oleh admin.',
      default: false,
      validate: (enabled) => enabled ? 'Anggota hanya dapat dibuat oleh admin.' : null,
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
