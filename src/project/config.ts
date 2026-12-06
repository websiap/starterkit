// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Blog',
  // One author, no member app: /app and /admin show as one app. The blog plugin serves `/` and `/admin` in place of
  // the disabled `home` plugin; `notes` is the starter's sample feature.
  areas: 'combined',
  disabled: ['notes', 'home'],
  // The sidebar: the blog's pages under "Konten" (their own `group`), the starter's site and account pages under
  // "Situs", settings first.
  nav: {
    group: { '/app/mcp': 'Situs', '/admin/settings': 'Situs', '/admin/brand': 'Situs', '/admin/users': 'Situs', '/admin/backup': 'Situs' },
    order: ['/admin/settings', '/admin/brand', '/admin/users', '/admin/backup'],
  },
} satisfies ProjectConfig
