// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// The lms plugin serves the catalog at /, "Kursus saya" at /app and the dashboard at /admin, so `home` is off.
export default {
  appName: 'Kursus',
  disabled: ['notes', 'home'],
  // Admin sidebar: Dashboard under "Menu", then the learning side, then the system pages.
  nav: {
    group: { '/admin/courses': 'Pembelajaran', '/admin/users': 'Pembelajaran', '/admin/settings': 'Sistem', '/admin/brand': 'Sistem', '/admin/backup': 'Sistem' },
  },
} satisfies ProjectConfig
