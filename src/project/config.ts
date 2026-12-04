// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'
// Relative: vitest.config.ts imports this file without the `@` alias.
import { loginName } from '../features/schoolpay/contract'

// The schoolpay plugin serves its own landing pages (/, /app, /admin), so the starter's `home` and `notes` are off.
// One app to the user: the starter's admin pages (Pengguna, Pengaturan, Backup) join the same sidebar.
export default {
  appName: 'Pembayaran Sekolah',
  disabled: ['home', 'notes'],
  areas: 'combined',
  roleLabels: { admin: 'Bendahara', member: 'Staf' },
  // Guardians sign in with their phone number, stored as digits (`628…`); staff keep their usernames (SPEC 9).
  username: {
    label: 'Username atau nomor HP',
    hint: 'Wali memakai nomor HP, misalnya 0812 3456 7890 (disimpan sebagai 6281234567890). Petugas memakai username.',
    normalize: loginName,
  },
} satisfies ProjectConfig
