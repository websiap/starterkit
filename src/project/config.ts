import type { ProjectConfig } from '@/server/plugin'

// Absensi replaces the starter's home pages (/, /app, /admin) with its own; notes are not part of it.
export default {
  appName: 'Absensi',
  disabled: ['home', 'notes'],
} satisfies ProjectConfig
