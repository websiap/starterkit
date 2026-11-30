// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

// Ruang Tim: one company per Worker. One app for everyone (`/app`, the plugin's own layout); the starter's admin pages
// (Pengaturan, Backup) and the plugin's Anggota page sit under "Pengelolaan" for Super User and Administrator, whose
// starter role is `admin`. People sign in by email and join through invitation links (docs/ruangtim/SPEC.md).
export default {
  appName: 'Ruang Tim',
  areas: 'combined',
  // `brand` (starter logo, icon, and manifest) is off: the plugin keeps its own logo in R2, its own
  // /manifest.webmanifest, and its service worker. Moving to `brand` is a later task (docs/brand/SPEC.md 8).
  disabled: ['home', 'notes', 'brand'],
  login: 'email',
  passwordMinLength: 8,
  roleLabels: { admin: 'Pengelola', member: 'Anggota' },
  // Accounts are managed on Anggota (/admin/anggota): the company role decides the starter role, so the starter's
  // users page and its API are off.
  replace: {
    '/admin/users': 'ruangtim',
    '/api/admin/users': 'ruangtim',
    '/api/admin/users/:id': 'ruangtim',
    '/api/admin/users/stats': 'ruangtim',
  },
  nav: { hide: ['/admin/users'] },
} satisfies ProjectConfig
