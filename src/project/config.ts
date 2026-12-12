// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Mizwala',
  disabled: ['notes'],
  // Starter pages in Mizwala's sidebar groups (src/features/mizwala/client.ts), in this order.
  nav: {
    order: ['/admin', '/admin/mizwala/layar', '/admin/mizwala/slide', '/admin/mizwala/info', '/admin/mizwala/musiman', '/admin/mizwala/media', '/admin/mizwala/waktu', '/admin/mizwala/fase', '/admin/mizwala/audio',
      '/admin/mizwala/tampilan', '/admin/brand', '/admin/settings', '/admin/users', '/admin/backup'],
    group: { '/admin': 'Utama', '/admin/brand': 'Pengaturan', '/admin/settings': 'Pengaturan', '/admin/users': 'Pengaturan', '/admin/backup': 'Pengaturan' },
    rename: { '/admin/settings': 'Pengaturan umum' },
  },
} satisfies ProjectConfig
