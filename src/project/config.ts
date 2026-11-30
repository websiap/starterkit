// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// The lms plugin serves the catalog at /, "Kursus saya" at /app and the dashboard at /admin, so `home` is off.
export default {
  appName: 'Zaduna Member',
  disabled: ['notes', 'home'],
} satisfies ProjectConfig
