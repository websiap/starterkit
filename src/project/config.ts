// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'QRIS Bridge',
  // One app: Beranda at /app for everyone, the bridge's pages under "Pengelolaan" for admins (its single owner).
  areas: 'combined',
  // The gb plugin serves /, /app, and /admin; there are no notes.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
