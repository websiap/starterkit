// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'PintasLink',
  // The pintaslink plugin serves `/`, `/app`, and `/admin`.
  disabled: ['home', 'notes'],
  areas: 'combined',
  siteLink: false,
} satisfies ProjectConfig
