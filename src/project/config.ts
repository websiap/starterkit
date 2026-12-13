// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'PintasLink',
  // The pintaslink plugin serves `/`, `/app`, and `/admin`.
  disabled: ['home', 'notes'],
  areas: 'combined',
  // A personal tool: one account, so no users page in the sidebar (it still works at its address).
  nav: { hide: ['/admin/users'] },
  siteLink: false,
} satisfies ProjectConfig
