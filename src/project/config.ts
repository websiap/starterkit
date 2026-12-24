// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'WebSIAP',
  // Members sign up (an admin turns on Pengaturan > Pendaftaran publik) and install from /app; admins manage releases
  // in /admin. Set SETUP_CODE in production so nobody else creates the first admin.
  // The installer plugin serves `/` (the landing page), `/app`, `/admin`, and Cloudflare's `/oauth/callback`;
  // there are no notes. MCP is enabled alongside `/oauth/callback` (starter reserves only MCP's own /oauth endpoints).
  disabled: ['home', 'notes'],
  // The starter's profile page with "Hapus akun" below it (src/features/installer/app/ProfilePage.tsx).
  replace: { '/app/profile': 'installer', '/admin/profile': 'installer' },
  // The installer's admin pages come first (src/features/installer/client.ts); the starter's, opened less often, below.
  nav: { group: { '/admin/users': 'Sistem', '/admin/settings': 'Sistem', '/admin/backup': 'Sistem' } },
  // Bottom bar on phones for both areas (mobileNavSplit keeps only the active area's entries).
  mobileNav: { primary: ['/app', '/app/pasang', '/app/akun', '/admin', '/admin/rilis', '/admin/pemasangan'] },
} satisfies ProjectConfig
