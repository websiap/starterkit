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
  // Admin menu: what is looked at every day, what is arranged now and then, and the application itself.
  nav: {
    rename: { '/admin/users': 'Petugas & akun' },
    group: {
      '/admin': 'Pantauan', '/admin/reports': 'Pantauan', '/admin/guests': 'Pantauan', '/admin/incidents': 'Pantauan',
      '/admin/schedule': 'Petugas', '/admin/users': 'Petugas',
      '/admin/settings': 'Sistem', '/admin/brand': 'Sistem', '/admin/backup': 'Sistem',
    },
  },
  // `/` only leads to the app.
  siteLink: false,
} satisfies ProjectConfig
