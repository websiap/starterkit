// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'RuangUjian',
  // The `ujian` plugin serves `/`, `/app`, and `/admin` itself.
  disabled: ['home', 'notes', 'mcp'],
  areas: 'combined',
  address: 'kamu',
  roleLabels: { admin: 'Admin', member: 'Pengajar' },
} satisfies ProjectConfig
