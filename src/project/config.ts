// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Resto',
  // A restaurant does not use these starter features (SPEC "Onboarding and navigation").
  disabled: ['notes', 'mcp'],
  // Beranda shows the active outlet's day instead of the starter's placeholder.
  replace: { '/app': 'resto' },
  nav: {
    group: {
      '/app': 'Operasional',
      '/admin': 'Kelola',
      '/admin/users': 'Kelola',
      '/admin/brand': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/backup': 'Sistem',
    },
    rename: {
      '/admin/settings': 'Pengaturan sistem',
    },
    order: ['/admin', '/admin/users', '/admin/brand', '/admin/settings', '/admin/backup'],
  },
} satisfies ProjectConfig
