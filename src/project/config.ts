// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Kioslink',
  // The kios plugin serves `/` (the storefront), `/app` (sends admins to /admin), and `/admin`.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
