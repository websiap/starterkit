import type { ProjectConfig } from '@/server/plugin'

// A receive-only mailbox for one domain (docs/mailbox/SPEC.md). Notes are not part of it.
export default {
  appName: 'Mailbox',
  disabled: ['notes'],
} satisfies ProjectConfig
