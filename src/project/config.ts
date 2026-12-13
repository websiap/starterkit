import type { ProjectConfig } from '@/server/plugin'

// One admin manages many Cloudflare accounts (docs/cf-manager/SPEC.md). Notes are not part of it; `cf` serves `/`
// (to the admin area), `/admin` (the overview), and `/app` (a note for non-admins) instead of `home`. One app, one sidebar.
export default {
  appName: 'CF Manager',
  disabled: ['notes', 'home', 'mcp'],
  areas: 'combined',
  siteLink: false,
  // The admin's work first; the starter's users, settings, and backup after.
  nav: { order: ['/admin', '/admin/dns', '/admin/tunnel', '/admin/workers', '/admin/analytics', '/admin/akun', '/admin/aktivitas'] },
  mobileNav: { primary: ['/admin', '/admin/dns', '/admin/tunnel', '/admin/workers'] },
} satisfies ProjectConfig
