// Starter settings this project changes. Every account sees all orders and participants with email and number, so only an
// admin makes accounts: public signup can never be turned on (migration `event_0013_close_signup` turned it off where it
// already was). It also decides whether a new Google account gets in, so that is closed too.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
  'auth.loginMode': { description: 'Pada mode Google-only, petugas hanya bisa masuk dengan akun Google yang sudah terdaftar di sini, dan petugas baru tidak bisa ditambahkan. Password hanya untuk admin.' },
  'auth.googleEnabled': { description: 'Tombol login tampil setelah diaktifkan dan kedua kredensial tersimpan. Hanya untuk akun Google yang sudah terdaftar di sini; orang baru tidak bisa mendaftar sendiri.' },
} satisfies SettingOverrides
