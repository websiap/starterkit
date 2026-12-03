// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// A small team manages its servers (docs/server-manager/SPEC.md). Notes are not part of it. One app, one sidebar.
export default {
  appName: 'Server Manager',
  disabled: ['notes'],
  areas: 'combined',
} satisfies ProjectConfig
