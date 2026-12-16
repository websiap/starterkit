// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Shopkit',
  // The shopkit plugin serves `/` (the storefront), `/app` (sends admins to /admin), and `/admin` (Home).
  disabled: ['home', 'notes'],
  nav: {
    // Admins have nothing to do on /app: no link to it in the account menu.
    hide: ['/app'],
    // Berdu calls staff accounts "Staf"; the starter's own settings page is the app's, not the store's.
    rename: { '/admin/users': 'Staf', '/admin/settings': 'Pengaturan aplikasi' },
    group: { '/admin/users': 'Sistem', '/admin/settings': 'Sistem', '/admin/brand': 'Sistem', '/admin/backup': 'Sistem' },
  },
  roleLabels: { admin: 'Staf', member: 'Tanpa akses toko' },
} satisfies ProjectConfig
