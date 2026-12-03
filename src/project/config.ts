// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// The schoolpay plugin serves its own landing pages (/, /app, /admin), so the starter's `home` and `notes` are off.
// One app to the user: the starter's admin pages (Pengguna, Pengaturan, Backup) join the same sidebar.
export default {
  appName: 'Pembayaran Sekolah',
  disabled: ['home', 'notes'],
  areas: 'combined',
  roleLabels: { admin: 'Bendahara', member: 'Staf' },
} satisfies ProjectConfig
