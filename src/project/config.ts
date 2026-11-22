import type { ProjectConfig } from '@/server/plugin'

// One admin manages many Cloudflare accounts (docs/cf-manager/SPEC.md). Notes are not part of it. `home` stays until
// the `cf` plugin serves `/` and the overview at `/app` (phase 1). One app, one sidebar.
export default {
  appName: 'CF Manager',
  disabled: ['notes'],
  areas: 'combined',
} satisfies ProjectConfig
