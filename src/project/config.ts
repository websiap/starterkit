// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'QRIS Bridge',
  // The bridge is run from /admin (Beranda included), by its owner. /app only tells other accounts they have no access.
  // The gb plugin serves /, /app, and /admin; there are no notes.
  disabled: ['home', 'notes'],
  nav: {
    group: {
      '/admin/users': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
    },
  },
} satisfies ProjectConfig
