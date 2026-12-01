import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'auth', title: 'Akun & Login', description: 'Aturan login dan pembuatan akun.', order: 100 },
    { id: 'auth-google', title: 'Login Google', description: 'Konfigurasi login Google untuk pengguna.', order: 110, toggle: 'auth.googleEnabled' },
  ],
  settings: {
    'auth.loginMode': {
      section: 'auth', type: 'select', label: 'Mode login', default: 'password', public: true,
      options: [{ value: 'password', label: 'Password dan Google (opsional)' }, { value: 'google-only', label: 'Google-only untuk pengguna' }],
      description: 'Pada mode Google-only, pengguna masuk lewat Google dan password hanya untuk admin.',
    },
    'auth.publicSignup': {
      section: 'auth',
      type: 'boolean',
      label: 'Pendaftaran publik',
      description: 'Izinkan akun member baru. Pada mode Google-only, akun dibuat saat login Google pertama. Setup admin pertama tetap tersedia.',
      default: false,
      public: true,
    },
    'auth.googleEnabled': { section: 'auth-google', type: 'boolean', label: 'Aktifkan login Google', description: 'Tombol login tampil setelah diaktifkan dan kedua kredensial tersimpan. Akun Google baru mengikuti Pendaftaran publik.', default: false },
    'auth.googleClientId': { section: 'auth-google', type: 'text', label: 'Google Client ID', description: 'Client ID dari OAuth client bertipe Web application.', default: '', maxLength: 256, validate: value => !value || /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value) ? null : 'Gunakan Client ID Google yang berakhiran .apps.googleusercontent.com.' },
    'auth.googleClientSecret': { section: 'auth-google', type: 'secret', label: 'Google Client Secret', description: 'Disimpan terenkripsi. Nilai yang tersimpan tidak ditampilkan kembali.', maxLength: 256 },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
