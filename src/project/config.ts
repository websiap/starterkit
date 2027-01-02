// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Ruang',
  // The cms plugin serves /, /app, and /admin.
  disabled: ['home'],
  // The starter's screens would sit under "Menu", which is also the screen of the site's menus.
  nav: { group: Object.fromEntries(['/admin/users', '/admin/settings', '/admin/brand', '/admin/backup'].map(path => [path, 'Kelola'])) },
} satisfies ProjectConfig
