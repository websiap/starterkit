// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Ruang',
  // The cms plugin serves /, /app, and /admin.
  disabled: ['home'],
  nav: {
    // The starter's screens would sit under "Menu", which is also the screen of the site's menus.
    group: Object.fromEntries(['/admin/users', '/admin/settings', '/admin/brand', '/admin/backup'].map(path => [path, 'Kelola'])),
    // Puts “Pengaturan” first under “Kelola” without moving the group up: a group sits where its first entry does, so the
    // entries that lead the groups above it are listed before it. The owner's own types keep their place under “Konten”.
    order: ['/admin', ...['artikel', 'halaman', 'kategori'].map(id => `/admin/types/${id}`), '/admin/menus', '/admin/home-page', '/admin/appearance', '/admin/settings'],
  },
} satisfies ProjectConfig
