// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Kioslink',
  // The kios plugin serves `/` (the storefront), `/app` (sends admins to /admin), and `/admin`.
  disabled: ['home', 'notes'],
  // The store's own menu comes first (src/features/kios/client.ts); the starter's pages sit below it.
  nav: {
    group: { '/admin/users': 'Sistem', '/admin/settings': 'Sistem', '/admin/brand': 'Sistem', '/admin/backup': 'Sistem' },
  },
} satisfies ProjectConfig
