// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'VaultKit',
  // A vault's email is its starter account's (SPEC "People and accounts").
  login: 'email',
  // `home` is replaced by the vault plugin: no public landing page, and the vault is the app's home (/app).
  disabled: ['notes', 'mcp', 'home'],
  // One owner uses the vault: /app and /admin show as one app (one sidebar, no "Admin" side to switch to).
  areas: 'combined',
  // No public site to go back to: / leads to the app (or the login).
  siteLink: false,
  // One person: the users page stays reachable by its URL, out of the way of the sidebar.
  nav: { hide: ['/admin/users'] },
} satisfies ProjectConfig
