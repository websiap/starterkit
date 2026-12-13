// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'SebarAyat',
  areas: 'combined',
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
