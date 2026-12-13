// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'SapaBot',
  areas: 'combined',
  disabled: ['home', 'notes'],
  roleLabels: { admin: 'Pemilik', member: 'Tim CS' },
  nav: {
    order: ['/app', '/app/inbox', '/app/leads', '/app/tickets', '/app/campaigns'],
    hide: ['/app/mcp'],
  },
  mobileNav: {
    primary: ['/app', '/app/inbox', '/app/leads', '/app/agent'],
  },
} satisfies ProjectConfig
