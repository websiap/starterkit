// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'AlurKerja',
  areas: 'combined',
  disabled: ['notes', 'home'],
} satisfies ProjectConfig
