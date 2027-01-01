// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Pantaw',
  disabled: ['notes'],
  nav: {
    group: {
      '/admin': 'Pemantauan',
      '/admin/servers': 'Pemantauan',
      '/admin/alerts': 'Pemantauan',
      '/admin/users': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
    },
    // Groups appear in the order of their first entry: the monitoring pages go first.
    order: ['/admin', '/admin/servers', '/admin/alerts'],
  },
} satisfies ProjectConfig
