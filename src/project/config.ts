// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'
// Relative: vitest.config.ts imports this file without the `@` alias.
import { loginName } from '../features/armada/phone'

export default {
  appName: 'Armada',
  // The armada plugin serves `/`, `/app`, and `/admin` itself.
  disabled: ['home', 'notes', 'mcp'],
  // One app to the user: employees see their pages, admins also "Pengelolaan".
  areas: 'combined',
  mobileNav: { primary: ['/app', '/app/pesan', '/app/pesanan', '/app/kalender'] },
  nav: { order: ['/admin/pesanan', '/admin/mobil', '/admin/laporan', '/admin/users'] },
  roleLabels: { admin: 'Admin', member: 'Pegawai' },
  // Accounts sign in with their phone number, stored as digits (`62…`) in `users.username` (SPEC 2).
  username: { label: 'Nomor telepon', hint: 'Contoh: 0812 3456 7890. Disimpan sebagai 6281234567890.', inputMode: 'tel', normalize: loginName },
  passwordMinLength: 8,
  sessionDays: 30,
  siteLink: false,
} satisfies ProjectConfig
