// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Websiap',
  // Members sign up (an admin turns on Pengaturan > Pendaftaran publik) and install from /app; admins manage releases
  // in /admin. Set SETUP_CODE in production so nobody else creates the first admin.
  // The installer plugin serves `/` (the landing page), `/app`, and `/admin`; there are no notes.
  // `mcp` is off because this project owns `/oauth/callback` (the redirect URI registered with Cloudflare for the
  // installer's sign-in), a path the MCP server reserves. Moving it would mean registering a new redirect URI.
  disabled: ['home', 'notes', 'mcp'],
  // The installer's admin pages come first (src/features/installer/client.ts); the starter's, opened less often, below.
  nav: { group: { '/admin/users': 'Sistem', '/admin/settings': 'Sistem', '/admin/backup': 'Sistem' } },
  // Bottom bar on phones for both areas (mobileNavSplit keeps only the active area's entries).
  mobileNav: { primary: ['/app', '/app/pasang', '/app/akun', '/admin', '/admin/rilis', '/admin/pemasangan'] },
} satisfies ProjectConfig
