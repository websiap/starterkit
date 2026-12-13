// Project choices for Flowkit. `main` does not have this file, so merging the starter never conflicts.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Flowkit',
  areas: 'combined',
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
