// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Jagawp',
  // One owner, one app: the admin pages (users, settings, backup) sit under "Pengelolaan".
  areas: 'combined',
  // The starter's example plugin and its MCP server have no use here.
  // `home` is turned off in phase 1, once the `sites` plugin serves `/`, `/app`, and `/admin`.
  disabled: ['notes', 'mcp'],
} satisfies ProjectConfig
