// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// A small team manages its servers (docs/server-manager/SPEC.md). One app, one short sidebar: `servers` serves `/`,
// `/app`, and `/admin` (all to the server list) instead of `home`. Notes, MCP (no server tools to offer), and the
// brand page (default logo and app icon) are not part of it.
export default {
  appName: 'Server Manager',
  disabled: ['notes', 'home', 'mcp', 'brand'],
  areas: 'combined',
} satisfies ProjectConfig
