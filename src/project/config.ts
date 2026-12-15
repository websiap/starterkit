// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'VaultKit',
  // A vault's email is its starter account's (SPEC "People and accounts").
  login: 'email',
  disabled: ['notes', 'mcp'],
} satisfies ProjectConfig
