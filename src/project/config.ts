// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Resto',
  // A restaurant does not use these starter features (SPEC "Onboarding and navigation").
  disabled: ['notes', 'mcp'],
  // Beranda shows the active outlet's day instead of the starter's placeholder.
  replace: { '/app': 'resto' },
} satisfies ProjectConfig
