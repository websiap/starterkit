// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'InfaqLink',
  // One app: Beranda (the donation summary) at /app, the infaq pages under "Pengelolaan" for admins.
  areas: 'combined',
  // The infaqlink plugin serves /, /app, and /admin; there are no notes.
  disabled: ['home', 'notes'],
  nav: { rename: { '/admin/settings': 'Pengaturan sistem' } },
} satisfies ProjectConfig
