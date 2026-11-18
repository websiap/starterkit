// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Acara',
  // One app: the organizer's pages at /app for every account, the starter's admin pages (Pengguna, Pengaturan, Backup)
  // under "Pengelolaan" for Pengelola. The event plugin serves `/` (the organizer page), `/app`, and `/admin`.
  areas: 'combined',
  disabled: ['home', 'notes'],
  roleLabels: { admin: 'Pengelola', member: 'Petugas' },
} satisfies ProjectConfig
