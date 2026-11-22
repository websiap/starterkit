import type { ProjectConfig } from '@/server/plugin'

// A receive-only mailbox for one domain (docs/mailbox/SPEC.md). Notes are not part of it. `home` stays for the admin
// dashboard; the mailbox serves the landing page, sends /app to the mail,
// and serves /admin/settings (the starter's form under the Email Routing guide's banner).
export default {
  appName: 'Mailbox',
  disabled: ['notes'],
  replace: { '/': 'mailbox', '/app': 'mailbox', '/admin/settings': 'mailbox' },
  nav: { hide: ['/app'] },
} satisfies ProjectConfig
