// This project's choices. `main` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: 'UrunJawab',
  // The urunjawab plugin serves `/`, `/app`, and `/admin`; private notes and MCP connections have no place in a public
  // community (docs/urunjawab/SPEC.md).
  disabled: ['home', 'notes', 'mcp'],
  areas: 'combined',
  address: 'kamu',
} satisfies ProjectConfig
