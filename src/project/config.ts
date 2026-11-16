// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Catat Bareng',
  // The catatbareng plugin serves /, /app, and /admin; there are no notes.
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
