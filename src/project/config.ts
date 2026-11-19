// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Akuntansi',
  // One app for the business owner: the admin pages (users, settings, backup) sit under "Pengelolaan".
  areas: 'combined',
  // The starter's example plugin has no place in the books.
  disabled: ['notes'],
  // The accounting home (setup wizard, then the dashboard) replaces the starter's /app page.
  replace: { '/app': 'ledger' },
} satisfies ProjectConfig
