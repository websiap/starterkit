// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'PosJaga',
  // The posjaga plugin serves /, /app, and /admin. There are no notes and no tools for AI clients.
  disabled: ['home', 'notes', 'mcp'],
  // Officers type a PIN on a phone; admins keep a password.
  memberPin: 6,
  roleLabels: { member: 'Petugas', admin: 'Admin' },
  mobileNav: { primary: ['/app', '/app/guests', '/app/history', '/admin', '/admin/reports', '/admin/guests', '/admin/incidents'] },
  nav: { rename: { '/admin/users': 'Petugas & akun' } },
  // `/` only leads to the app.
  siteLink: false,
} satisfies ProjectConfig
