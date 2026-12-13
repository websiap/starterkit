// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'SebarAyat',
  areas: 'combined',
  disabled: ['home', 'notes', 'mcp'],
  nav: {
    order: [
      '/app',
      '/admin/sebarayat/ayat',
      '/admin/sebarayat/qari',
      '/admin/users',
      '/admin/settings',
      '/admin/brand',
      '/admin/backup',
    ],
    group: {
      '/app': 'Utama',
      '/admin/sebarayat/ayat': 'Konten',
      '/admin/sebarayat/qari': 'Konten',
      '/admin/users': 'Sistem',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
    },
    rename: {
      '/admin/settings': 'Pengaturan umum',
    },
  },
} satisfies ProjectConfig
