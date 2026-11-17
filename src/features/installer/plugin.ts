import { definePlugin } from '@/server/plugin'

// The web installer (docs/decisions/0002-web-installer.md): the page at `/`, the Cloudflare API relay, the release
// catalog, and the probe of an installed app. No tables: installations are read from the user's own account.
export default definePlugin({ name: 'installer' })
