// Starter settings this project changes. Every account sees the donors and may mark a donation paid, so only an admin
// makes accounts: public signup can never be turned on (migration `donations_0027_close_signup` turned it off where it
// already was). It also decides whether a new Google account gets in, so that is closed too.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
  'auth.googleEnabled': { description: 'Tombol login tampil setelah diaktifkan dan kedua kredensial tersimpan. Hanya untuk akun Google yang sudah terdaftar di sini; orang baru tidak bisa mendaftar sendiri.' },
} satisfies SettingOverrides
