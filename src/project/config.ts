// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// `home` stays on until the lms plugin serves /, /app and /admin itself (PLAN phase 2).
export default {
  appName: 'Zaduna Member',
  disabled: ['notes'],
} satisfies ProjectConfig
