import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { navLabel, roleLabel, roleTitle } from '@/app.config'
import { t } from '@/locale'

const declaration = defineSettings({
  sections: [
    { id: 'auth', title: t('Akun & Login'), description: t('Aturan login dan pembuatan akun.'), order: 100 },
    { id: 'auth-google', title: t('Login Google'), description: t('Konfigurasi login Google untuk pengguna.'), order: 110, toggle: 'auth.googleEnabled' },
  ],
  settings: {
    'auth.loginMode': {
      section: 'auth', type: 'select', label: t('Mode login'), default: 'password', public: true,
      options: [{ value: 'password', label: t('Password dan Google (opsional)') }, { value: 'google-only', label: t('Google-only untuk pengguna') }],
      description: t('Pada mode Google-only, pengguna masuk lewat Google dan password hanya untuk {admin}.', { admin: roleLabel('admin') }),
    },
    'auth.publicSignup': {
      section: 'auth',
      type: 'boolean',
      label: t('Pendaftaran publik'),
      description: t('Siapa pun bisa mendaftar sendiri, langsung menjadi {member}, dan melihat semua yang bisa dilihat {member}. Jika dimatikan, hanya {admin} yang bisa menambah orang.', { member: roleLabel('member'), admin: roleLabel('admin') }),
      default: false,
      public: true,
    },
    // Public so the users page knows when to show the password field. Turning it off asks for the password too (settings/server.ts).
    'auth.confirmAdminChanges': {
      section: 'auth',
      type: 'boolean',
      label: t('Minta kata sandi saat mengubah akun {admin}', { admin: roleLabel('admin') }),
      description: t('{Admin} harus mengisi kata sandinya sendiri untuk mengganti kata sandi {admin} di halaman {users}, menambah {admin}, atau menjadikan seseorang {admin}. Ini melindungi aplikasi jika perangkat {admin} yang masih masuk dipakai orang lain. Mereset kata sandi {member} tidak memintanya.', { Admin: roleTitle('admin'), admin: roleLabel('admin'), member: roleLabel('member'), users: navLabel('/admin/users', t('Pengguna')) }),
      default: true,
      public: true,
    },
    'auth.googleEnabled': { section: 'auth-google', type: 'boolean', label: t('Aktifkan login Google'), description: t('Tombol login tampil setelah diaktifkan dan kedua kredensial tersimpan. Orang yang belum punya akun tidak otomatis bisa masuk.'), default: false },
    'auth.googleClientId': { section: 'auth-google', type: 'text', label: 'Google Client ID', description: t('Client ID dari OAuth client bertipe Web application.'), default: '', maxLength: 256, validate: value => !value || /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value) ? null : t('Gunakan Client ID Google yang berakhiran .apps.googleusercontent.com.') },
    'auth.googleClientSecret': { section: 'auth-google', type: 'secret', label: 'Google Client Secret', description: t('Disimpan terenkripsi. Nilai yang tersimpan tidak ditampilkan kembali.'), maxLength: 256 },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
