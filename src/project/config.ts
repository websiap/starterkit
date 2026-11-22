import type { ProjectConfig } from '@/server/plugin'

// A receive-only shared inbox for one domain (docs/mailbox/SPEC.md). Notes are not part of it. `home` stays for the admin
// dashboard; the mailbox serves the landing page, sends /app to the mail,
// and serves /admin/settings (the starter's form under the Email Routing guide's banner).
export default {
  appName: 'Mailbox',
  disabled: ['notes'],
  replace: { '/': 'mailbox', '/app': 'mailbox', '/admin/settings': 'mailbox' },
  nav: { hide: ['/app'] },
  // One inbox for everyone, one menu: the admin entries sit in a group of their own, shown to admins only.
  areas: 'combined',
} satisfies ProjectConfig
