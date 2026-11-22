import type { ProjectConfig } from '@/server/plugin'

// A receive-only mailbox for one domain (docs/mailbox/SPEC.md). Notes are not part of it. `home` stays for the admin
// dashboard; the mailbox serves the landing page and sends /app to the mail.
export default {
  appName: 'Mailbox',
  disabled: ['notes'],
  replace: { '/': 'mailbox', '/app': 'mailbox' },
  nav: { hide: ['/app'] },
} satisfies ProjectConfig
