import type { ProjectConfig } from '@/server/plugin'

// Absensi replaces the starter's home pages (/, /app, /admin) with its own; notes are not part of it.
export default {
  appName: 'Absensi',
  disabled: ['home', 'notes'],
  // Sidebar headings of the starter's own admin entries; those of Absensi are in its client.ts.
  nav: {
    group: {
      '/admin/users': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
    },
  },
} satisfies ProjectConfig
