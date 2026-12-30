// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'RuangJadwal',
  // The `jadwal` plugin serves `/`, `/app`, and `/admin` itself.
  disabled: ['home', 'notes', 'mcp'],
  areas: 'combined',
} satisfies ProjectConfig
