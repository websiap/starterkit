// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'AlurKerja',
  areas: 'combined',
  disabled: ['notes', 'home'],
  // The starter's route, with the reason when an account still has work (features/alurkerja/accounts.ts).
  replace: { '/api/admin/users/:id': 'alurkerja' },
  // Sidebar headings of the starter's own entries; those of AlurKerja are in its client.ts.
  nav: {
    group: {
      '/app/mcp': 'Integrasi',
      '/admin/users': 'Organisasi',
      '/admin/settings': 'Sistem',
      '/admin/brand': 'Sistem',
      '/admin/backup': 'Sistem',
    },
  },
} satisfies ProjectConfig
