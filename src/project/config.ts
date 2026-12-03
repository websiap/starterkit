// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Feedback',
  // One app for the team (docs/feedback/SPEC.md, "Staff pages"): Inbox, Masukan, Bantuan, and Rilis for everyone; Produk
  // and the starter's admin pages (Pengguna, Pengaturan, Backup) under "Pengelolaan" for Pengelola.
  areas: 'combined',
  // The feedback plugin serves `/` (the product list), `/app` (the Inbox), and `/admin`; there are no notes.
  disabled: ['home', 'notes'],
  roleLabels: { admin: 'Pengelola', member: 'Tim support' },
  nav: { order: ['/app', '/app/masukan', '/app/bantuan', '/app/rilis', '/admin/feedback/produk', '/admin/feedback/ai'] },
} satisfies ProjectConfig
