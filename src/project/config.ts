// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Keepit',
  // The Karakeep app's login form asks for an email, and lists are shared by email (docs/keepit/SPEC.md, "Accounts").
  login: 'email',
  disabled: ['notes'],
  // `home` stays for the admin dashboard; the landing page and the app's first page are ours.
  replace: { '/': 'keepit', '/app': 'keepit' },
} satisfies ProjectConfig
