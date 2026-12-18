import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'Memokit', areas: 'combined', disabled: ['notes', 'mail', 'home'], siteLink: false,
  nav: {
    order: ['/app', '/app/spaces', '/app/docs', '/app/graph', '/app/tombstones', '/app/mcp', '/app/api-keys', '/app/maintenance'],
    group: { '/app/mcp': 'Integrasi', '/app/api-keys': 'Integrasi', '/app/maintenance': 'Sistem' },
  },
} satisfies ProjectConfig
